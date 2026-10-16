import "server-only";

import { db } from "@/lib/db";

import { listModels } from "./ai-models";
import { capFor, generationLimits, slotsInUse, type GenerationLimits } from "./generation-limits";

/**
 * Platform admin -> Tasks & schedules: what the worker is doing now, what is
 * waiting and when it runs, generations by stage, how full each model's slots
 * are, the Autopilot schedule, and jobs that ran out of attempts. Read only,
 * apart from the limits and the retry button (their own routes).
 */

/** Plain names for job types, as the page shows them. */
export const JOB_LABEL: Record<string, string> = {
  "content.generate": "Generation: write prompt and start",
  "content.poll": "Generation: check progress",
  "studio.script": "Studio script",
  "brand.memory": "Brand memory",
  "assistant.summary": "Assistant chat summary",
  "notify.deliver": "Notification",
  "push.send": "Phone notification",
  "marketing.send": "Marketing email",
  "publish.post": "Social post",
  "tiktok.status": "TikTok post status",
  "tiktok.comments": "TikTok comments sweep",
  "automation.run": "WhatsApp automation",
  "autopilot.tick": "Autopilot schedule check",
  "autopilot.run": "Autopilot post",
  "autopilot.finish": "Autopilot finish",
  "billing.sweep": "Billing sweep",
  "system.prune": "Housekeeping",
  "system.noop": "Test job",
};

export interface QueueOverview {
  at: string;
  counts: { due: number; scheduled: number; running: number; deadDay: number };
  running: Array<{ id: string; type: string; label: string; org: string | null; since: string | null; attempt: string }>;
  waiting: Array<{ id: string; type: string; label: string; org: string | null; runAt: string; attempt: string; note: string | null }>;
  dead: Array<{ id: string; type: string; label: string; org: string | null; at: string | null; error: string | null }>;
  generations: Array<{ id: string; org: string | null; model: string; media: string; stage: "queued" | "starting" | "rendering"; since: string }>;
  models: Array<{ key: string; label: string; inUse: number; cap: number }>;
  slots: { inUse: number; cap: number };
  limits: GenerationLimits;
  autopilots: Array<{ id: string; name: string; org: string | null; nextRunAt: string; paused: string | null }>;
}

const attemptOf = (j: { attempts: number; maxAttempts: number }) => `${j.attempts} of ${j.maxAttempts}`;

export async function queueOverview(now: Date = new Date()): Promise<QueueOverview> {
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const [running, waiting, due, scheduled, dead, deadDay, generating, limits, slots, models, autopilots] = await Promise.all([
    db.job.findMany({ where: { status: "RUNNING" }, orderBy: { lockedAt: "asc" }, take: 50, select: { id: true, type: true, attempts: true, maxAttempts: true, lockedAt: true, organizationId: true } }),
    db.job.findMany({ where: { status: "QUEUED" }, orderBy: { runAt: "asc" }, take: 60, select: { id: true, type: true, runAt: true, attempts: true, maxAttempts: true, lastError: true, organizationId: true } }),
    db.job.count({ where: { status: "QUEUED", runAt: { lte: now } } }),
    db.job.count({ where: { status: "QUEUED", runAt: { gt: now } } }),
    db.job.findMany({ where: { status: "DEAD" }, orderBy: { finishedAt: "desc" }, take: 30, select: { id: true, type: true, finishedAt: true, lastError: true, organizationId: true } }),
    db.job.count({ where: { status: "DEAD", finishedAt: { gte: dayAgo } } }),
    db.generatedAsset.findMany({
      where: { status: "GENERATING" },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: { id: true, organizationId: true, modelKey: true, mediaType: true, createdAt: true, externalRequestId: true, metadata: true },
    }),
    generationLimits(),
    slotsInUse(),
    listModels({ enabledOnly: true }),
    db.autopilot.findMany({ where: { enabled: true, nextRunAt: { not: null } }, orderBy: { nextRunAt: "asc" }, take: 20, select: { id: true, name: true, nextRunAt: true, organizationId: true, pausedReason: true } }),
  ]);

  const orgIds = [...new Set([...running, ...waiting, ...dead, ...generating, ...autopilots].map((r) => r.organizationId).filter((x): x is string => Boolean(x)))];
  const orgs = new Map((await db.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } })).map((o) => [o.id, o.name]));
  const orgName = (id: string | null) => (id ? (orgs.get(id) ?? "Unknown organisation") : null);
  const label = (type: string) => JOB_LABEL[type] ?? type;
  const modelLabel = new Map(models.map((m) => [m.key, m.label]));

  return {
    at: now.toISOString(),
    counts: { due, scheduled, running: running.length, deadDay },
    running: running.map((j) => ({ id: j.id, type: j.type, label: label(j.type), org: orgName(j.organizationId), since: j.lockedAt?.toISOString() ?? null, attempt: attemptOf(j) })),
    waiting: waiting.map((j) => ({ id: j.id, type: j.type, label: label(j.type), org: orgName(j.organizationId), runAt: j.runAt.toISOString(), attempt: attemptOf(j), note: j.lastError })),
    dead: dead.map((j) => ({ id: j.id, type: j.type, label: label(j.type), org: orgName(j.organizationId), at: j.finishedAt?.toISOString() ?? null, error: j.lastError })),
    generations: generating.map((a) => {
      const slotAt = (a.metadata as { slotAt?: string } | null)?.slotAt;
      return {
        id: a.id,
        org: orgName(a.organizationId),
        model: (a.modelKey && modelLabel.get(a.modelKey)) || a.modelKey || "Default model",
        media: a.mediaType === "IMAGE" ? "Image" : "Video",
        stage: a.externalRequestId ? "rendering" : slotAt ? "starting" : "queued",
        since: a.createdAt.toISOString(),
      };
    }),
    models: models.map((m) => ({ key: m.key, label: m.label, inUse: slots.byModel[m.key] ?? 0, cap: capFor(limits, m.key) })),
    slots: { inUse: slots.total, cap: limits.maxRunning },
    limits,
    autopilots: autopilots.map((a) => ({ id: a.id, name: a.name, org: orgName(a.organizationId), nextRunAt: a.nextRunAt!.toISOString(), paused: a.pausedReason })),
  };
}
