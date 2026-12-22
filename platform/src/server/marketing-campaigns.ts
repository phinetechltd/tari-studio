import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { OPERATOR_NAME, PRODUCT_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { EMAIL_RE } from "@/lib/marketing-import";
import { renderMarketingEmail, type EmailBrand, type MergeValues, EXAMPLE_VALUES } from "@/lib/marketing-email";
import { formatMoney } from "@/lib/money";
import { paged, pageRequest, type PageRequest } from "@/lib/pagination";
import type { Principal } from "@/lib/rbac";

import { sendEmail } from "./email";
import { DeferJob, enqueue } from "./jobs";
import { marketingSettings, newUnsubscribeToken } from "./marketing-contacts";
import { templateInputSchema } from "./marketing-templates";
import { getPricing } from "./pricing-store";

/**
 * Platform admin -> Marketing: sending. A campaign copies the design in, lists its
 * recipients (one MarketingSend row each), and the worker sends them at the speed set
 * in Marketing settings (job marketing.send), skipping anyone who unsubscribed in the
 * meantime. A single email is a campaign of one, so it has the same history.
 */

// ── what goes into every email ──────────────────────────────────────────

const siteUrl = () => env().APP_BASE_URL.replace(/\/$/, "");

export async function emailBrand(): Promise<EmailBrand> {
  const settings = await marketingSettings();
  return { productName: PRODUCT_NAME, siteUrl: siteUrl(), footer: settings.footer, operatorName: OPERATOR_NAME };
}

/** "KES 2,350 a month": the cheapest paid plan in the price list in force. */
export async function plansFrom(): Promise<string> {
  const pricing = await getPricing();
  const paid = Object.values(pricing.plans)
    .map((p) => p.monthlyCents)
    .filter((c) => c > 0);
  return paid.length ? `${formatMoney(Math.min(...paid))} a month` : "";
}

export function valuesFor(contact: { company: string; category: string | null; segment: string | null; website: string | null }, plans: string): MergeValues {
  return { company: contact.company, category: contact.category, segment: contact.segment, website: contact.website, plans_from: plans };
}

export const unsubscribePageUrl = (token: string) => `${siteUrl()}/unsubscribe/${token}`;
const oneClickUrl = (token: string) => `${siteUrl()}/api/marketing/unsubscribe?token=${encodeURIComponent(token)}`;

/** List-Unsubscribe (with one-click POST): what Gmail and Yahoo ask of bulk senders. */
export function unsubscribeHeaders(token: string): Record<string, string> {
  const mailbox = env().EMAIL_REPLY_TO ?? SUPPORT_EMAIL;
  return {
    "List-Unsubscribe": `<${oneClickUrl(token)}>, <mailto:${mailbox}?subject=unsubscribe>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

// ── audiences ───────────────────────────────────────────────────────────

export const audienceSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("all") }),
  z.object({
    type: z.literal("filter"),
    categories: z.array(z.string().max(80)).max(50).default([]),
    tags: z.array(z.string().max(60)).max(50).default([]),
  }),
  z.object({ type: z.literal("contacts"), contactIds: z.array(z.string().max(40)).min(1).max(5000) }),
]);
export type Audience = z.infer<typeof audienceSchema>;

/** Only contacts that can be emailed: an address, and not unsubscribed or bounced. */
function audienceWhere(a: Audience): Prisma.MarketingContactWhereInput {
  const base: Prisma.MarketingContactWhereInput = { status: "ACTIVE", email: { not: null } };
  if (a.type === "all") return base;
  if (a.type === "contacts") return { ...base, id: { in: a.contactIds } };
  const or: Prisma.MarketingContactWhereInput[] = [];
  if (a.categories.length) or.push({ category: { in: a.categories.filter((c) => c !== "(none)") } }, ...(a.categories.includes("(none)") ? [{ category: null }] : []));
  if (a.tags.length) or.push({ tags: { hasSome: a.tags } });
  return or.length ? { ...base, OR: or } : { ...base, id: "__none__" };
}

export async function audienceCount(a: Audience) {
  const where = audienceWhere(a);
  const [count, sample] = await Promise.all([db.marketingContact.count({ where }), db.marketingContact.findMany({ where, orderBy: { company: "asc" }, take: 5, select: { company: true, email: true } })]);
  return { count, sample };
}

// ── creating a campaign ─────────────────────────────────────────────────

export const campaignInputSchema = z
  .object({
    name: z.string().trim().max(120).optional(),
    templateId: z.string().max(40).nullish(),
    content: templateInputSchema.omit({ name: true }),
    /** A bulk campaign's recipients */
    audience: audienceSchema.optional(),
    /** One email: an existing contact, or an address (added as a contact so unsubscribing works) */
    single: z
      .object({
        contactId: z.string().max(40).optional(),
        email: z.string().trim().toLowerCase().max(254).optional(),
        company: z.string().trim().max(200).optional(),
      })
      .optional(),
  })
  .refine((v) => Boolean(v.audience) !== Boolean(v.single), "Choose who gets it: a group of contacts or one email.");
export type CampaignInput = z.infer<typeof campaignInputSchema>;

async function singleRecipient(s: NonNullable<CampaignInput["single"]>) {
  if (s.contactId) {
    const c = await db.marketingContact.findUnique({ where: { id: s.contactId } });
    if (!c) throw new ApiError(404, "NOT_FOUND", "That contact no longer exists.");
    return c;
  }
  const email = s.email ?? "";
  if (!EMAIL_RE.test(email)) throw new ApiError(400, "BAD_REQUEST", "Enter a valid email address.");
  const existing = await db.marketingContact.findUnique({ where: { email } });
  if (existing) return existing;
  return db.marketingContact.create({
    data: { company: s.company?.trim() || email.split("@")[1]!, email, source: "Single email", unsubscribeToken: newUnsubscribeToken() },
  });
}

/** Creates the campaign with its recipient list and queues the sending. */
export async function createCampaign(principal: Principal, input: CampaignInput, request?: Request) {
  const content = input.content;
  let recipients: Array<{ id: string; email: string }>;
  let kind: "BULK" | "SINGLE";
  let name = input.name?.trim() || "";

  if (input.single) {
    const c = await singleRecipient(input.single);
    if (!c.email) throw new ApiError(400, "NO_EMAIL", `${c.company} has no email address yet. Add one first.`);
    if (c.status !== "ACTIVE") throw new ApiError(409, "SUPPRESSED", `${c.email} ${c.status === "UNSUBSCRIBED" ? "unsubscribed" : "bounced"}, so it cannot be emailed.`);
    recipients = [{ id: c.id, email: c.email }];
    kind = "SINGLE";
    name ||= `Email to ${c.company}`;
  } else {
    const rows = await db.marketingContact.findMany({ where: audienceWhere(input.audience!), select: { id: true, email: true }, take: 50_000 });
    recipients = rows.filter((r): r is { id: string; email: string } => Boolean(r.email));
    kind = "BULK";
    name ||= content.subject;
  }
  if (recipients.length === 0) throw new ApiError(400, "NO_RECIPIENTS", "Nobody in that group can be emailed (no address, unsubscribed or bounced).");

  const campaign = await db.$transaction(async (tx) => {
    const c = await tx.marketingCampaign.create({
      data: {
        name: name.slice(0, 120),
        kind,
        templateId: input.templateId ?? null,
        subject: content.subject,
        preheader: content.preheader,
        heroImage: content.heroImage,
        body: content.body,
        audience: (input.audience ?? { type: "single", email: recipients[0]!.email }) as Prisma.InputJsonValue,
        total: recipients.length,
        createdById: principal.userId,
      },
    });
    await tx.marketingSend.createMany({ data: recipients.map((r) => ({ campaignId: c.id, contactId: r.id, email: r.email })), skipDuplicates: true });
    return c;
  });
  await enqueue("marketing.send", { campaignId: campaign.id }, { dedupeKey: `marketing.send:${campaign.id}`, maxAttempts: 5 });
  await audit({ userId: principal.userId, action: "MARKETING_SEND", entity: "MarketingCampaign", entityId: campaign.id, changes: { name: campaign.name, kind, recipients: recipients.length }, request });
  return { id: campaign.id, total: recipients.length };
}

export async function cancelCampaign(principal: Principal, id: string, request?: Request) {
  const c = await db.marketingCampaign.findUnique({ where: { id }, select: { status: true } });
  if (!c) throw new ApiError(404, "NOT_FOUND", "That campaign no longer exists.");
  if (c.status === "SENT" || c.status === "CANCELLED") return { status: c.status };
  await db.$transaction([
    db.marketingCampaign.update({ where: { id }, data: { status: "CANCELLED", finishedAt: new Date() } }),
    db.marketingSend.updateMany({ where: { campaignId: id, status: "QUEUED" }, data: { status: "SKIPPED", error: "Cancelled before it was sent" } }),
  ]);
  await recount(id);
  await audit({ userId: principal.userId, action: "MARKETING_CANCEL", entity: "MarketingCampaign", entityId: id, request });
  return { status: "CANCELLED" };
}

// ── sending (the worker) ────────────────────────────────────────────────

async function recount(id: string) {
  const groups = await db.marketingSend.groupBy({ by: ["status"], where: { campaignId: id }, _count: true });
  const n = (s: string) => groups.find((g) => g.status === s)?._count ?? 0;
  await db.marketingCampaign.update({ where: { id }, data: { sent: n("SENT"), failed: n("FAILED"), skipped: n("SKIPPED") } });
  return { queued: n("QUEUED") + n("SENDING") };
}

/**
 * One batch of a campaign: up to the per-minute limit, one by one. More left: the job
 * comes back in a minute (DeferJob, no attempt used). A send interrupted half-way (the
 * worker stopped) is marked failed rather than sent twice.
 */
export async function processCampaign(campaignId: string, now: Date = new Date()): Promise<{ sent: number; failed: number; skipped: number; remaining: number }> {
  const campaign = await db.marketingCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return { sent: 0, failed: 0, skipped: 0, remaining: 0 };
  const result = { sent: 0, failed: 0, skipped: 0, remaining: 0 };
  if (campaign.status === "CANCELLED" || campaign.status === "SENT") return result;

  await db.marketingSend.updateMany({
    where: { campaignId, status: "SENDING", createdAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "FAILED", error: "Interrupted while sending; not resent to avoid a duplicate" },
  });
  if (campaign.status === "QUEUED") await db.marketingCampaign.update({ where: { id: campaignId }, data: { status: "SENDING", startedAt: now } });

  const [settings, brand, plans] = await Promise.all([marketingSettings(), emailBrand(), plansFrom()]);
  const batch = await db.marketingSend.findMany({ where: { campaignId, status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: settings.perMinute, include: { contact: true } });

  for (const send of batch) {
    // Cancelled from the console half-way through a batch: stop at once.
    const live = await db.marketingCampaign.findUnique({ where: { id: campaignId }, select: { status: true } });
    if (live?.status === "CANCELLED") break;
    const c = send.contact;
    if (c.status !== "ACTIVE" || !c.email) {
      await db.marketingSend.update({ where: { id: send.id }, data: { status: "SKIPPED", error: c.status === "UNSUBSCRIBED" ? "Unsubscribed" : c.status === "BOUNCED" ? "Address bounced" : "No email address" } });
      result.skipped++;
      continue;
    }
    // Claimed first, so a second worker (or a retry) never sends it again.
    const claimed = await db.marketingSend.updateMany({ where: { id: send.id, status: "QUEUED" }, data: { status: "SENDING" } });
    if (claimed.count === 0) continue;

    const email = renderMarketingEmail({
      subject: campaign.subject,
      preheader: campaign.preheader,
      heroImage: campaign.heroImage,
      body: campaign.body,
      values: valuesFor(c, plans),
      brand,
      unsubscribeUrl: unsubscribePageUrl(c.unsubscribeToken),
    });
    const sent = await sendEmail({ to: c.email, subject: email.subject, text: email.text, html: email.html, headers: unsubscribeHeaders(c.unsubscribeToken) }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (sent.ok) {
      await db.$transaction([
        db.marketingSend.update({ where: { id: send.id }, data: { status: "SENT", sentAt: new Date(), error: null } }),
        db.marketingContact.update({ where: { id: c.id }, data: { lastEmailedAt: new Date() } }),
      ]);
      result.sent++;
    } else {
      const error = (sent.error ?? "Not sent").slice(0, 300);
      await db.marketingSend.update({ where: { id: send.id }, data: { status: "FAILED", error } });
      // The mail server refused the address outright (src/server/email.ts): stop emailing it.
      if (/^The server refused /.test(error)) await db.marketingContact.update({ where: { id: c.id }, data: { status: "BOUNCED" } });
      result.failed++;
    }
  }

  const { queued } = await recount(campaignId);
  result.remaining = queued;
  const after = await db.marketingCampaign.findUnique({ where: { id: campaignId }, select: { status: true } });
  if (queued === 0 && after?.status === "SENDING") await db.marketingCampaign.update({ where: { id: campaignId }, data: { status: "SENT", finishedAt: new Date() } });
  return result;
}

/** The worker's handler: one batch now, the next a minute later. */
export async function runCampaignJob(campaignId: string) {
  const r = await processCampaign(campaignId);
  if (r.remaining > 0) throw new DeferJob(60_000, `Marketing email: ${r.remaining} left to send; next batch in a minute`);
}

// ── test sends and previews ─────────────────────────────────────────────

/** Sends the design to the signed-in admin, with example values (or a chosen contact's). */
export async function sendTest(principal: Principal, content: z.infer<typeof campaignInputSchema>["content"], contactId?: string | null) {
  const user = await db.user.findUnique({ where: { id: principal.userId }, select: { email: true } });
  if (!user?.email) throw new ApiError(400, "NO_EMAIL", "Your account has no email address.");
  const contact = contactId ? await db.marketingContact.findUnique({ where: { id: contactId } }) : null;
  const [brand, plans] = await Promise.all([emailBrand(), plansFrom()]);
  const values = contact ? valuesFor(contact, plans) : { ...EXAMPLE_VALUES, plans_from: plans || EXAMPLE_VALUES.plans_from };
  const email = renderMarketingEmail({ ...content, values, brand, unsubscribeUrl: `${siteUrl()}/unsubscribe/test` });
  const r = await sendEmail({ to: user.email, subject: `[Test] ${email.subject}`, text: email.text, html: email.html });
  if (!r.ok) throw new ApiError(502, "EMAIL_FAILED", `The test could not be sent: ${r.error ?? "the mail server refused it"}.`);
  return { to: user.email };
}

// ── reading ─────────────────────────────────────────────────────────────

/** One page of campaigns and single emails, newest first. */
export async function listCampaigns(req: PageRequest = pageRequest(1)) {
  const [items, total] = await Promise.all([
    db.marketingCampaign.findMany({ orderBy: { createdAt: "desc" }, skip: req.skip, take: req.take, select: { id: true, name: true, kind: true, subject: true, status: true, total: true, sent: true, failed: true, skipped: true, createdAt: true, startedAt: true, finishedAt: true } }),
    db.marketingCampaign.count(),
  ]);
  return paged(items, total, req);
}

export async function campaignDetail(id: string, status?: string, page = 1, pageSize = 100) {
  const campaign = await db.marketingCampaign.findUnique({ where: { id } });
  if (!campaign) throw new ApiError(404, "NOT_FOUND", "That campaign no longer exists.");
  const where: Prisma.MarketingSendWhereInput = { campaignId: id, ...(status ? { status } : {}) };
  const [sends, count] = await Promise.all([
    db.marketingSend.findMany({ where, orderBy: [{ sentAt: "desc" }, { createdAt: "asc" }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, email: true, status: true, error: true, sentAt: true, contact: { select: { id: true, company: true } } } }),
    db.marketingSend.count({ where }),
  ]);
  return { campaign, sends, count, page, pageSize };
}

export async function sentLastDays(days = 30) {
  return db.marketingSend.count({ where: { status: "SENT", sentAt: { gte: new Date(Date.now() - days * 86_400_000) } } });
}

// ── unsubscribing (public) ──────────────────────────────────────────────

const mask = (email: string) => {
  const [user, domain] = email.split("@");
  return `${user!.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(6, user!.length - 2)))}@${domain}`;
};

export async function contactForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const c = await db.marketingContact.findUnique({ where: { unsubscribeToken: token }, select: { company: true, email: true, status: true } });
  return c ? { company: c.company, email: c.email ? mask(c.email) : null, unsubscribed: c.status === "UNSUBSCRIBED" } : null;
}

/** Marks the contact unsubscribed; queued emails to them are skipped. Idempotent. */
export async function unsubscribe(token: string, how: "page" | "one-click", request?: Request) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const c = await db.marketingContact.findUnique({ where: { unsubscribeToken: token }, select: { id: true, status: true } });
  if (!c) return null;
  if (c.status !== "UNSUBSCRIBED") {
    await db.$transaction([
      db.marketingContact.update({ where: { id: c.id }, data: { status: "UNSUBSCRIBED", unsubscribedAt: new Date() } }),
      db.marketingSend.updateMany({ where: { contactId: c.id, status: "QUEUED" }, data: { status: "SKIPPED", error: "Unsubscribed" } }),
    ]);
    await audit({ action: "MARKETING_UNSUBSCRIBE", entity: "MarketingContact", entityId: c.id, changes: { how }, request });
  }
  return { unsubscribed: true };
}
