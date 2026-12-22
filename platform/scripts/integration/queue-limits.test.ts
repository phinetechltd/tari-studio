import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import type { Principal } from "@/lib/rbac";
import { grantCredits } from "@/server/credits";
import { assetView, pollGeneration, requestGeneration, submitGeneration } from "@/server/generation";
import { forgetGenerationLimits, generationLimits, reserveSlot, saveGenerationLimits, slotsInUse } from "@/server/generation-limits";
import { claimNext, defer, DeferJob, enqueue, retryDead } from "@/server/jobs";
import { queueOverview } from "@/server/queue-admin";

import { addMember, makeOrg, makeUser, rejection, uid } from "./_helpers";

/**
 * The work queue and generation slots: a model with no free slot makes its generation wait
 * (never fail) without using up an attempt; the platform-wide limit applies across models;
 * slots free up when a result is ready; a generation that waits too long is refunded; the
 * worker can keep slow jobs out of its last slot; and the admin view shows all of it.
 */

describe("the work queue and generation slots", () => {
  let dir: string;
  let admin: Principal;
  let orgId: string;
  let userId: string;

  const image = (prompt: string, modelKey?: string) =>
    requestGeneration({ organizationId: orgId, userId, mode: "image", prompt, aspectRatio: "1:1", modelKey });

  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "tari-queue-"));
    process.env.STORAGE_DIR = path.relative(process.cwd(), dir);
    process.env.SIMULATOR_GEN_MS = "0";
    resetEnvCache();
    const { user: a } = await makeUser({ isPlatformAdmin: true });
    admin = { userId: a.id, organizationId: null, role: "SUPER_ADMIN", extraPermissions: [], enabledModules: new Set(), mfa: true };
    // An INTERNAL organisation: no plan limit on parallel generations, so only the slots decide.
    const org = await makeOrg({ plan: "INTERNAL" });
    const { user } = await makeUser();
    await addMember(user.id, org.id, "OWNER");
    orgId = org.id;
    userId = user.id;
    await db.$transaction((tx) => grantCredits(tx, { organizationId: orgId, credits: 500, grantKey: `test:${orgId}`, note: "test" }));
    // Nothing earlier in this run may hold a slot that would skew the counts.
    await db.generatedAsset.updateMany({ where: { status: "GENERATING" }, data: { status: "FAILED", error: "cleared by the queue test" } });
  });

  after(async () => {
    await db.platformSetting.deleteMany({ where: { key: "generationLimits" } });
    forgetGenerationLimits();
    await db.$disconnect();
    await rm(dir, { recursive: true, force: true });
  });

  it("waits for a free model slot instead of failing, and starts once one frees up", async () => {
    await saveGenerationLimits(admin, { maxRunning: 10, defaultPerModel: 1, perModel: {} });
    assert.equal((await generationLimits()).defaultPerModel, 1);

    const first = await image("a red tomato on a white plate");
    const second = await image("a green pepper on a white plate");
    await submitGeneration(first.id, false);
    assert.ok((await db.generatedAsset.findUniqueOrThrow({ where: { id: first.id } })).externalRequestId, "the first one took the model's slot");

    const waited = await rejection(() => submitGeneration(second.id, false));
    assert.ok(waited instanceof DeferJob, "a full model defers the job");
    assert.match((waited as DeferJob).message, /free slot on this model \(1 of 1 in use\)/);
    const queued = await db.generatedAsset.findUniqueOrThrow({ where: { id: second.id } });
    assert.equal(queued.status, "GENERATING", "never failed for being busy");
    assert.equal(assetView(queued).stage, "queued");

    await pollGeneration(first.id, 0);
    assert.equal((await db.generatedAsset.findUniqueOrThrow({ where: { id: first.id } })).status, "READY");
    await submitGeneration(second.id, false);
    const started = await db.generatedAsset.findUniqueOrThrow({ where: { id: second.id } });
    assert.equal(assetView(started).stage, "rendering");
    await pollGeneration(second.id, 0);
  });

  it("applies the platform-wide limit across models, and per-model numbers override the default", async () => {
    await saveGenerationLimits(admin, { maxRunning: 1, defaultPerModel: 5, perModel: { "soul-2": 3 } });
    const a = await image("market stall at dawn");
    const b = await requestGeneration({ organizationId: orgId, userId, mode: "video", prompt: "a boda rider at dawn", seconds: 5, aspectRatio: "9:16" });
    await submitGeneration(a.id, false);
    const blocked = await rejection(() => submitGeneration(b.id, false));
    assert.match((blocked as DeferJob).message, /1 of 1 in use across the platform/);
    assert.equal((await slotsInUse()).total, 1);

    const overview = await queueOverview();
    const stages = new Map(overview.generations.map((g) => [g.id, g.stage]));
    assert.equal(stages.get(a.id), "rendering");
    assert.equal(stages.get(b.id), "queued");
    assert.equal(overview.models.find((m) => m.key === "soul-2")?.cap, 3);
    assert.deepEqual(overview.slots, { inUse: 1, cap: 1 });

    await pollGeneration(a.id, 0);
    await submitGeneration(b.id, false);
    await pollGeneration(b.id, 0);
  });

  it("refunds a generation that could not start for hours, with a plain message", async () => {
    await saveGenerationLimits(admin, { maxRunning: 10, defaultPerModel: 1, perModel: {} });
    const holder = await image("holds the only slot");
    await submitGeneration(holder.id, false);
    const stale = await image("waited all afternoon");
    await db.generatedAsset.update({ where: { id: stale.id }, data: { createdAt: new Date(Date.now() - 3 * 3600_000) } });
    await submitGeneration(stale.id, false);
    const failed = await db.generatedAsset.findUniqueOrThrow({ where: { id: stale.id } });
    assert.equal(failed.status, "FAILED");
    assert.match(failed.error ?? "", /could not start\. Your credits were returned/);
    await pollGeneration(holder.id, 0);
  });

  it("serialises the last slot: two takers, one winner", async () => {
    await saveGenerationLimits(admin, { maxRunning: 10, defaultPerModel: 1, perModel: {} });
    const x = await image("first taker");
    const y = await image("second taker");
    const [rx, ry] = await Promise.all([reserveSlot(x.id, x.modelKey), reserveSlot(y.id, y.modelKey)]);
    assert.equal([rx.ok, ry.ok].filter(Boolean).length, 1, "exactly one gets the slot");
    await db.generatedAsset.updateMany({ where: { id: { in: [x.id, y.id] } }, data: { status: "FAILED" } });
  });

  it("puts a deferred job back without using an attempt, keeps slow jobs out of the last slot, and replays a dead job", async () => {
    // Jobs of these types left by earlier runs would be claimed first (oldest runAt wins).
    await db.job.updateMany({ where: { type: { in: ["system.noop", "studio.script"] }, status: { in: ["QUEUED", "RUNNING"] } }, data: { status: "DONE" } });
    const id = (await enqueue("system.noop", { n: uid() }, { maxAttempts: 2 }))!;
    const claimed = await claimNext("test-worker", ["system.noop"]);
    assert.equal(claimed?.id, id);
    assert.equal(claimed?.attempts, 1);
    await defer(id, 60_000, "Waiting for a free slot");
    const back = await db.job.findUniqueOrThrow({ where: { id } });
    assert.equal(back.status, "QUEUED");
    assert.equal(back.attempts, 0, "the attempt is given back");
    assert.ok(back.runAt.getTime() > Date.now() + 50_000);
    assert.equal(back.lastError, "Waiting for a free slot");

    const slow = (await enqueue("studio.script", { messageId: `none-${uid()}` }))!;
    const quick = (await enqueue("system.noop", { n: uid() }))!;
    const got = await claimNext("test-worker", ["studio.script", "system.noop"], new Date(), ["studio.script"]);
    assert.equal(got?.id, quick, "with slow jobs excluded, the quick one is claimed");
    await db.job.updateMany({ where: { id: { in: [slow, quick] } }, data: { status: "DONE" } });

    await db.job.update({ where: { id }, data: { status: "DEAD", attempts: 2 } });
    assert.equal(await retryDead(id), true);
    const replay = await db.job.findUniqueOrThrow({ where: { id } });
    assert.equal(replay.status, "QUEUED");
    assert.equal(replay.attempts, 0);
    assert.equal(await retryDead(id), false, "only a dead job can be replayed");
    await db.job.update({ where: { id }, data: { status: "DONE" } });
  });

  it("refuses limit changes from anyone but a platform admin, and checks the numbers", async () => {
    const owner: Principal = { userId, organizationId: orgId, role: "OWNER", extraPermissions: [], enabledModules: new Set(), mfa: true };
    assert.equal(((await rejection(() => saveGenerationLimits(owner, { maxRunning: 5, defaultPerModel: 2, perModel: {} }))) as { status: number }).status, 403);
    await assert.rejects(saveGenerationLimits(admin, { maxRunning: 0, defaultPerModel: 2, perModel: {} }));
  });
});
