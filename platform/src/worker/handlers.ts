import "server-only";
import { runAssemble } from "@/server/film";
import { runAfterTheme, runDevelop, runDirections, runScreenplay } from "@/server/stories";
import { runCastFaces, runStorybookImport } from "@/server/storybook-import";

import type { JobRow } from "@/server/jobs";
import { pruneFinished } from "@/server/jobs";
import { pruneBuckets } from "@/lib/ratelimit";
import { db } from "@/lib/db";
import { aiCreditsSweep } from "@/server/ai-credits";
import { bytePlusBillingSweep } from "@/server/byteplus-billing";
import { autopilotTick, finishAutopilotRun, runAutopilot } from "@/server/autopilot";
import { summariseThread } from "@/server/assistant-memory";
import { runAutomation } from "@/server/automations";
import { learnBrandMemory } from "@/server/brand-memory";
import { pollGeneration, submitGeneration } from "@/server/generation";
import { deliverNotification } from "@/server/notify";
import { publishPost } from "@/server/social";
import { checkTikTokStatus, sweepTikTokComments } from "@/server/tiktok-posting";
import { writeScriptForMessage } from "@/server/studio";
import { sendPush } from "@/server/web-push";
import { runCampaignJob } from "@/server/marketing-campaigns";
import { runBillingSweep } from "@/server/subscriptions";

/**
 * Job handlers, keyed by job type. Each must be idempotent: delivery is
 * at-least-once (see src/server/jobs.ts).
 *
 * Later workstreams register theirs here: `publish.post`, `insights.pull`,
 * `report.daily`, `channel.health`.
 */

function assetIdOf(job: JobRow): string {
  const id = (job.payload as { assetId?: unknown } | null)?.assetId;
  if (typeof id !== "string") throw new Error(`${job.type} job ${job.id} has no assetId`);
  return id;
}

export type JobHandler = (job: JobRow) => Promise<void>;

export const handlers: Record<string, JobHandler> = {
  /** Does nothing, successfully. Used to prove the queue end to end. */
  "system.noop": async () => undefined,

  /** Hourly housekeeping. */
  "system.prune": async () => {
    await pruneBuckets();
    await pruneFinished();
    await db.idempotencyKey.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } },
    });
    // The delivery log keeps six months; alert marks outlive any period they guard.
    await db.notificationDelivery.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 180 * 86_400_000) } } });
    await db.alertMark.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 400 * 86_400_000) } } });
  },

  /** Every minute: plan credit grants, renewals, expiries, reminders, stale checkouts (src/server/subscriptions.ts). */
  "billing.sweep": async () => {
    const r = await runBillingSweep();
    if (r.granted || r.renewed || r.failed || r.expired || r.reminded) console.info("[worker] billing sweep", r);
    // Provider credit expiries and AI budget alerts (throttled to every five minutes). Alerts only.
    const ai = await aiCreditsSweep();
    if (ai && (ai.expired || ai.alerts.length)) console.info("[worker] AI credits", ai);
    // The BytePlus balance and token packs from BytePlus itself (every 30 minutes, when billing keys are set).
    const bp = await bytePlusBillingSweep();
    if (bp?.error) console.warn("[worker] BytePlus billing sync", bp.error);
    else if (bp && Math.abs(bp.adjustedUsd) >= 0.01) console.info("[worker] BytePlus balance synced", { availableUsd: bp.availableUsd, adjustedUsd: bp.adjustedUsd });
  },

  /** Sends one queued email or SMS (src/server/notify.ts). */
  "notify.deliver": async (job) => {
    const id = (job.payload as { deliveryId?: unknown } | null)?.deliveryId;
    if (typeof id !== "string") throw new Error(`notify.deliver job ${job.id} has no deliveryId`);
    await deliverNotification(id, job.attempts >= job.maxAttempts);
  },

  /** Sends a generation to the provider (src/server/generation.ts). */
  "content.generate": async (job) => {
    await submitGeneration(assetIdOf(job), job.attempts >= job.maxAttempts);
  },

  /** Rewrites what the Studio has learned about a brand from recent feedback (src/server/brand-memory.ts). */
  "brand.memory": async (job) => {
    const brandId = (job.payload as { brandId?: unknown } | null)?.brandId;
    if (typeof brandId !== "string") throw new Error(`brand.memory job ${job.id} has no brandId`);
    await learnBrandMemory(brandId);
  },

  /** Sends a notification as a push to the people's subscribed phones (src/server/web-push.ts). */
  "push.send": async (job) => {
    const p = job.payload as { userIds?: unknown; title?: unknown; body?: unknown; href?: unknown; tag?: unknown } | null;
    const userIds = Array.isArray(p?.userIds) ? p.userIds.filter((x): x is string => typeof x === "string") : [];
    if (typeof p?.title !== "string" || userIds.length === 0) throw new Error(`push.send job ${job.id} has no title or people`);
    await sendPush(userIds, { title: p.title, body: typeof p.body === "string" ? p.body : null, href: typeof p.href === "string" ? p.href : null, tag: typeof p.tag === "string" ? p.tag : undefined });
  },

  /** One batch of a marketing campaign; comes back a minute later until all are sent (src/server/marketing-campaigns.ts). */
  "marketing.send": async (job) => {
    const id = (job.payload as { campaignId?: unknown } | null)?.campaignId;
    if (typeof id !== "string") throw new Error(`marketing.send job ${job.id} has no campaignId`);
    await runCampaignJob(id);
  },

  /** Story Studio: the story directions for a new idea (src/server/stories.ts). */
  "story.directions": async (job) => {
    const id = (job.payload as { storyId?: unknown } | null)?.storyId;
    if (typeof id !== "string") throw new Error(`story.directions job ${job.id} has no storyId`);
    await runDirections(id, job.attempts >= job.maxAttempts);
  },

  /** Story Studio: develops the chosen direction into the storybook and its scenes. */
  "story.develop": async (job) => {
    const id = (job.payload as { storyId?: unknown } | null)?.storyId;
    if (typeof id !== "string") throw new Error(`story.develop job ${job.id} has no storyId`);
    await runDevelop(id, job.attempts >= job.maxAttempts);
  },

  /** Story Studio: reads an uploaded storybook PDF into a story (src/server/storybook-import.ts). */
  "story.import": async (job) => {
    const p = (job.payload ?? {}) as { storyId?: unknown; characters?: unknown; fileName?: unknown; waits?: unknown };
    if (typeof p.storyId !== "string") throw new Error(`story.import job ${job.id} has no storyId`);
    await runStorybookImport(
      p.storyId,
      { characters: p.characters !== false, fileName: typeof p.fileName === "string" ? p.fileName : undefined, waits: typeof p.waits === "number" ? p.waits : 0 },
      job.attempts >= job.maxAttempts,
    );
  },

  /** Story Studio: after a book is read, its cast's faces are cut from its own pictures (src/server/storybook-import.ts). */
  "story.cast-faces": async (job) => {
    const id = (job.payload as { storyId?: unknown } | null)?.storyId;
    if (typeof id !== "string") throw new Error(`story.cast-faces job ${job.id} has no storyId`);
    await runCastFaces(id);
  },

  /** Story Studio: the screenplay pass, each scene's conversation and wardrobe (src/server/stories.ts). */
  "story.screenplay": async (job) => {
    const id = (job.payload as { storyId?: unknown } | null)?.storyId;
    if (typeof id !== "string") throw new Error(`story.screenplay job ${job.id} has no storyId`);
    await runScreenplay(id);
  },

  /** Story Studio: a theme picture finished; the scenes waiting for it are drawn from it (src/server/stories.ts). */
  "story.after-theme": async (job) => {
    const p = job.payload as { assetId?: unknown; sceneIds?: unknown } | null;
    if (typeof p?.assetId !== "string") throw new Error(`story.after-theme job ${job.id} has no assetId`);
    await runAfterTheme(p.assetId, Array.isArray(p.sceneIds) ? p.sceneIds.filter((x): x is string => typeof x === "string") : undefined);
  },

  /** Story Studio: joins the scene clips into one film with captions (src/server/film.ts). */
  "story.assemble": async (job) => {
    const id = (job.payload as { storyId?: unknown } | null)?.storyId;
    if (typeof id !== "string") throw new Error(`story.assemble job ${job.id} has no storyId`);
    await runAssemble(id, job.attempts >= job.maxAttempts);
  },

  /** Writes a Studio /script into its message (src/server/studio.ts). */
  "studio.script": async (job) => {
    const id = (job.payload as { messageId?: unknown } | null)?.messageId;
    if (typeof id !== "string") throw new Error(`studio.script job ${job.id} has no messageId`);
    await writeScriptForMessage(id, job.attempts >= job.maxAttempts);
  },

  /** Folds old messages of a long assistant chat into its summary (src/server/assistant-memory.ts). */
  "assistant.summary": async (job) => {
    const p = job.payload as { threadId?: unknown; limit?: unknown } | null;
    if (typeof p?.threadId !== "string") throw new Error(`assistant.summary job ${job.id} has no threadId`);
    await summariseThread(p.threadId, typeof p.limit === "number" ? p.limit : 40);
  },

  /** Checks on a submitted generation and finishes, fails or re-schedules it. */
  "content.poll": async (job) => {
    const n = Number((job.payload as { n?: unknown } | null)?.n ?? 0);
    await pollGeneration(assetIdOf(job), Number.isFinite(n) ? n : 0);
  },

  /** Autopilot: queue a run for every autopilot whose slot has arrived (src/server/autopilot.ts). */
  "autopilot.tick": async () => {
    await autopilotTick();
  },

  /** Autopilot: start one scheduled run. */
  "autopilot.run": async (job) => {
    const p = job.payload as { autopilotId?: unknown; slot?: unknown; manual?: unknown } | null;
    if (typeof p?.autopilotId !== "string" || typeof p.slot !== "string") throw new Error(`autopilot.run job ${job.id} is missing its autopilot or slot`);
    await runAutopilot(p.autopilotId, p.slot, p.manual === true);
  },

  /** Autopilot: when the picture or video is ready, write the caption and post it or hold it for approval. */
  "autopilot.finish": async (job) => {
    const p = job.payload as { runId?: unknown; n?: unknown } | null;
    if (typeof p?.runId !== "string") throw new Error(`autopilot.finish job ${job.id} has no runId`);
    await finishAutopilotRun(p.runId, typeof p.n === "number" ? p.n : 0);
  },

  /** Publishes one scheduled post to Facebook, Instagram or TikTok (src/server/social.ts). */
  "publish.post": async (job) => {
    const postId = (job.payload as { postId?: unknown } | null)?.postId;
    if (typeof postId !== "string") throw new Error(`publish.post job ${job.id} has no postId`);
    await publishPost(postId);
  },

  /** Asks TikTok how a publish is going (src/server/tiktok-posting.ts). */
  "tiktok.status": async (job) => {
    const p = job.payload as { postId?: unknown; n?: unknown } | null;
    if (typeof p?.postId !== "string") throw new Error(`tiktok.status job ${job.id} has no postId`);
    await checkTikTokStatus(p.postId, typeof p.n === "number" ? p.n : 0);
  },

  /** Every few minutes: new TikTok comments become COMMENT_RECEIVED automation events. */
  "tiktok.comments": async () => {
    const r = await sweepTikTokComments();
    if (r.events) console.info("[worker] TikTok comments", r);
  },

  /** Runs one automation for one event (src/server/automations.ts). */
  "automation.run": async (job) => {
    const p = job.payload as { automationId?: unknown; eventKey?: unknown; context?: unknown } | null;
    if (typeof p?.automationId !== "string" || typeof p.eventKey !== "string") {
      throw new Error(`automation.run job ${job.id} is missing automationId or eventKey`);
    }
    await runAutomation({ automationId: p.automationId, eventKey: p.eventKey, context: (p.context ?? {}) as Record<string, never> });
  },
};
