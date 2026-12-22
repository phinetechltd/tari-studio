import { z } from "zod";

import { ApiError, handler, parseBody } from "@/lib/api";
import { hit } from "@/lib/ratelimit";
import { listSubscriptions, removeSubscription, saveSubscription } from "@/server/web-push";

export const dynamic = "force-dynamic";

/** The phones and browsers that get this person's notifications. */
export const GET = handler({ account: true }, async ({ account }) => ({
  devices: (await listSubscriptions(account!.userId)).map((d) => ({ id: d.id, label: d.label, createdAt: d.createdAt, lastUsedAt: d.lastUsedAt, endpoint: d.endpoint })),
}));

/** Turns notifications on for this phone (the browser's push subscription). */
export const POST = handler({ account: true }, async ({ account, request }) => {
  const limit = await hit(`push-subscribe:${account!.userId}`, { limit: 30, windowSec: 3600 });
  if (!limit.allowed) throw new ApiError(429, "RATE_LIMITED", "Too many tries. Please wait a while and try again.");
  const raw = await request.json().catch(() => null);
  return saveSubscription(account!.userId, raw);
});

const removeBody = z.object({ endpoint: z.string().min(1).max(2000) });

/** Turns notifications off for a phone. */
export const DELETE = handler({ account: true }, async ({ account, request }) => {
  const { endpoint } = await parseBody(request, removeBody);
  await removeSubscription(account!.userId, endpoint);
  return { removed: true };
});
