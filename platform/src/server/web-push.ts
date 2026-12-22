import "server-only";

import webpush from "web-push";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { PRODUCT_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { db } from "@/lib/db";
import { openJson, sealJson, secretsAvailable } from "@/lib/secrets";

import { enqueue } from "./jobs";

/**
 * Push notifications for the installed app (the PWA). Whenever someone gets an
 * in-app notification (the bell), each phone or browser they subscribed also gets
 * a push, so "Your video is ready" arrives with the app closed.
 *
 * The VAPID key pair is generated on first use and kept in PlatformSetting,
 * encrypted with CREDENTIALS_KEY; nobody has to configure anything. Without a
 * CREDENTIALS_KEY, push is simply unavailable and the app says so.
 */

const KEY = "webPushVapid";
const SCOPE = "platform:webPushVapid";

interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

let cached: VapidKeys | null = null;

async function vapidKeys(): Promise<VapidKeys | null> {
  if (cached) return cached;
  if (!secretsAvailable()) return null;
  const row = await db.platformSetting.findUnique({ where: { key: KEY } });
  if (row?.cipherText && row.iv && row.authTag) {
    const keys = openJson<VapidKeys>(SCOPE, { cipherText: row.cipherText, iv: row.iv, authTag: row.authTag });
    if (keys?.publicKey && keys.privateKey) return (cached = keys);
  }
  // First use: make the pair once. A race between two processes is settled by the unique key.
  const fresh = webpush.generateVAPIDKeys();
  const sealed = sealJson(SCOPE, fresh);
  try {
    await db.platformSetting.create({ data: { key: KEY, value: null, cipherText: sealed.cipherText, iv: sealed.iv, authTag: sealed.authTag } });
    return (cached = fresh);
  } catch {
    cached = null;
    return vapidKeys();
  }
}

/** The public key the browser subscribes with, or null when push cannot work on this server. */
export async function pushPublicKey(): Promise<string | null> {
  return (await vapidKeys())?.publicKey ?? null;
}

export const subscriptionSchema = z.object({
  endpoint: z.string().url("That push address is not valid.").max(2000).refine((u) => u.startsWith("https://"), "Push needs a secure address."),
  keys: z.object({ p256dh: z.string().min(10).max(500), auth: z.string().min(8).max(200) }),
  label: z.string().trim().max(80).optional(),
});

/** One person's phones and browsers; past this the oldest stops getting notifications. */
export const MAX_DEVICES = 20;

export async function saveSubscription(userId: string, raw: unknown): Promise<{ id: string }> {
  if (!(await pushPublicKey())) throw new ApiError(503, "PUSH_UNAVAILABLE", "Notifications on this phone are not available yet. Please try again later.");
  const input = subscriptionSchema.parse(raw);
  // The same endpoint signed in as someone else now belongs to this person.
  const saved = await db.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, label: input.label ?? null },
    update: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, ...(input.label !== undefined ? { label: input.label } : {}) },
    select: { id: true },
  });
  const extra = await db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (extra.length) await db.pushSubscription.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  return saved;
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

export async function listSubscriptions(userId: string) {
  return db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true, label: true, createdAt: true, lastUsedAt: true, endpoint: true } });
}

export interface PushMessage {
  title: string;
  body?: string | null;
  /** Where a tap on the notification opens (a path on this site) */
  href?: string | null;
  /** Notifications with the same tag replace each other on the phone */
  tag?: string;
}

/** Whether any of these people have a phone subscribed (so notify() can skip the job entirely). */
export async function anySubscribed(userIds: string[]): Promise<boolean> {
  if (userIds.length === 0) return false;
  return (await db.pushSubscription.count({ where: { userId: { in: userIds } } })) > 0;
}

/** Only links on this site: "//elsewhere" is another site to a browser. */
export const safePushHref = (href: string | null | undefined) => (href && href.startsWith("/") && !href.startsWith("//") ? href : "/app");

/**
 * Queues the push for a bell notification (the worker sends it: push.send), but only
 * when someone in the list has a phone subscribed. Never throws: the bell row is
 * already written, and a push is a courtesy on top of it.
 */
export async function queuePush(userIds: string[], message: PushMessage, opts: { dedupeKey: string; organizationId?: string | null }): Promise<boolean> {
  try {
    if (!(await anySubscribed(userIds))) return false;
    await enqueue("push.send", { userIds, title: message.title, body: message.body ?? null, href: message.href ?? null, tag: message.tag }, { dedupeKey: opts.dedupeKey, organizationId: opts.organizationId ?? null, maxAttempts: 2 });
    return true;
  } catch (error) {
    console.error("[push] not queued", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Sends a push to every subscribed device of these people. A device the push service
 * says is gone (404, 410) is removed; other failures are counted and left for next time.
 * `transport` is only replaced by the tests.
 */
type Transport = typeof webpush.sendNotification;

export async function sendPush(userIds: string[], message: PushMessage, transport: Transport = webpush.sendNotification.bind(webpush)): Promise<{ sent: number; removed: number; failed: number }> {
  const keys = await vapidKeys();
  if (!keys || userIds.length === 0) return { sent: 0, removed: 0, failed: 0 };
  const subs = await db.pushSubscription.findMany({ where: { userId: { in: userIds } } });
  const payload = JSON.stringify({
    title: message.title.slice(0, 120),
    body: (message.body ?? "").slice(0, 300),
    href: safePushHref(message.href),
    tag: message.tag ?? null,
  });
  let sent = 0;
  let removed = 0;
  let failed = 0;
  for (const s of subs) {
    try {
      await transport({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        TTL: 24 * 3600,
        urgency: "normal",
        vapidDetails: { subject: `mailto:${SUPPORT_EMAIL}`, publicKey: keys.publicKey, privateKey: keys.privateKey },
      });
      sent++;
      await db.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        removed++;
      } else {
        failed++;
        console.error(`[push] ${PRODUCT_NAME} push not delivered (${status ?? "network"})`, s.id);
      }
    }
  }
  return { sent, removed, failed };
}
