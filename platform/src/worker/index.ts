import os from "node:os";

import { db } from "@/lib/db";
import { refreshPlatformConfig } from "@/lib/platform-config";
import { claimNext, complete, defer, DeferJob, enqueue, fail, reapStale, type JobRow } from "@/server/jobs";

import { handlers } from "./handlers";

/**
 * The background worker: `npm run worker`, and its own systemd unit in
 * production. It shares the database with the web process and nothing else.
 *
 * Loop: claim due jobs, up to WORKER_CONCURRENCY at once → run each handler →
 * mark it done, fail it with backoff, or put it back to wait (DeferJob, when a
 * model has no free generation slot). Slow AI jobs (the prompt director, scripts,
 * brand memory) never take the last slot, so polls, notifications and publishing
 * keep moving. On SIGTERM it stops claiming and lets running jobs finish, so a
 * deploy does not abandon a post half-published.
 */

const workerId = `${os.hostname()}:${process.pid}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 2000);
const STALE_AFTER_MS = 15 * 60_000;
const JOB_TIMEOUT_MS = 5 * 60_000;
const CONCURRENCY = Math.min(16, Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 4) || 4));
/** Jobs that wait on an AI model for up to a few minutes. */
const SLOW_TYPES = ["content.generate", "studio.script", "story.import", "story.screenplay", "brand.memory", "assistant.summary", "autopilot.run", "marketing.send"];
/** How many slow jobs may run together: all but one slot, so quick jobs always get through. */
const SLOW_CAP = CONCURRENCY > 1 ? CONCURRENCY - 1 : 1;

let stopping = false;
const running = new Map<string, { promise: Promise<void>; slow: boolean }>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runJob(job: JobRow): Promise<void> {
  const handler = handlers[job.type];
  if (!handler) {
    // An unknown type will never succeed by retrying, so it is parked at once.
    await fail(job.id, new Error(`No handler registered for "${job.type}"`), new Date());
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      handler(job),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error(`Timed out after ${JOB_TIMEOUT_MS} ms`)), JOB_TIMEOUT_MS);
      }),
    ]);
    await complete(job.id);
  } catch (e) {
    if (e instanceof DeferJob) {
      await defer(job.id, e.delayMs, e.message);
      return;
    }
    const outcome = await fail(job.id, e);
    console.error(`[worker] ${job.type} ${job.id} failed (${outcome}):`, e instanceof Error ? e.message : e);
  } finally {
    clearTimeout(timer);
  }
}

/** Recurring work is scheduled by enqueueing with a per-interval dedupe key. */
async function scheduleRecurring(now = new Date()): Promise<void> {
  const hour = now.toISOString().slice(0, 13); // 2026-09-21T15
  await enqueue("system.prune", {}, { dedupeKey: `system.prune:${hour}`, maxAttempts: 2 });
  const minute = now.toISOString().slice(0, 16); // 2026-09-21T15:04
  await enqueue("billing.sweep", {}, { dedupeKey: `billing.sweep:${minute}`, maxAttempts: 1 });
  // TikTok has no comment webhooks for the Business API: look every three minutes.
  const threeMinutes = Math.floor(now.getTime() / 180_000);
  await enqueue("tiktok.comments", {}, { dedupeKey: `tiktok.comments:${threeMinutes}`, maxAttempts: 1 });
  await enqueue("autopilot.tick", {}, { dedupeKey: `autopilot.tick:${minute}`, maxAttempts: 1 });
}

async function main(): Promise<void> {
  console.info(`[worker] ${workerId} started, ${CONCURRENCY} at a time`);
  let lastReap = 0;
  let lastSchedule = 0;

  process.on("SIGTERM", () => (stopping = true));
  process.on("SIGINT", () => (stopping = true));

  while (!stopping) {
    // Keys and modes a platform admin saved in the console (throttled to every 10 s).
    await refreshPlatformConfig();
    const now = Date.now();
    if (now - lastReap > 60_000) {
      lastReap = now;
      const reaped = await reapStale(STALE_AFTER_MS);
      if (reaped.requeued || reaped.dead) console.warn("[worker] reaped stale jobs", reaped);
    }
    if (now - lastSchedule > 60_000) {
      lastSchedule = now;
      await scheduleRecurring();
    }

    if (running.size >= CONCURRENCY) {
      // Every slot is busy: wait for one to free up (or a poll interval, to keep housekeeping going).
      await Promise.race([...[...running.values()].map((r) => r.promise), sleep(POLL_MS)]);
      continue;
    }
    const slowRunning = [...running.values()].filter((r) => r.slow).length;
    const job = await claimNext(workerId, undefined, new Date(), slowRunning >= SLOW_CAP ? SLOW_TYPES : undefined);
    if (!job) {
      await sleep(POLL_MS);
      continue;
    }
    const promise = runJob(job)
      .catch((e) => console.error(`[worker] ${job.type} ${job.id} crashed:`, e))
      .finally(() => running.delete(job.id));
    running.set(job.id, { promise, slow: SLOW_TYPES.includes(job.type) });
  }

  await Promise.all([...running.values()].map((r) => r.promise));
  console.info(`[worker] ${workerId} stopped`);
  // Open database connections and timers would keep the process alive until systemd kills it.
  await db.$disconnect().catch(() => undefined);
  process.exit(0);
}

main().catch((e) => {
  console.error("[worker] fatal", e);
  process.exit(1);
});
