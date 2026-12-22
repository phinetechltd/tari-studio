import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import type { Principal } from "@/lib/rbac";
import {
  adjustProviderCredits,
  alertProviderOutOfCredits,
  checkAiBudgets,
  getBudget,
  getBytePlusPrices,
  providerBalance,
  recordTopUp,
  saveBudget,
  saveBytePlusPrices,
} from "@/server/ai-credits";
import { recentLedgerMoves, usageReport } from "@/server/ai-usage";
import { grantCredits } from "@/server/credits";
import { pollGeneration, requestGeneration, submitGeneration } from "@/server/generation";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

/**
 * BytePlus regression, end to end, with ModelArk answered by a stub (nothing real is called or
 * spent): a picture and a video go through the real pipeline (request, charge, submit, poll,
 * download), each finished render is costed from its reported usage at the admin's rates and
 * drawn from the BytePlus balance, and the Higgsfield balance is untouched.
 */

const BASE = "https://bp.test/api/v3";
const calls: Array<{ method: string; url: string; body: unknown }> = [];

function stubModelArk(files: { png: Buffer; mp4: Buffer }, opts: { videoTokens?: number | null } = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    if (!url.startsWith("https://bp.test/")) return real(input, init);
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("/images/generations")) return json({ data: [{ url: "https://bp.test/out/picture.png" }], usage: { generated_images: 1, output_tokens: 16384, total_tokens: 16384 } });
    if (url.endsWith("/contents/generations/tasks") && method === "POST") return json({ id: "cgt-regression-1" });
    if (url.includes("/contents/generations/tasks/")) {
      return json({ id: "cgt-regression-1", status: "succeeded", content: { video_url: "https://bp.test/out/clip.mp4" }, ...(opts.videoTokens === null ? {} : { usage: { completion_tokens: opts.videoTokens ?? 246_840, total_tokens: opts.videoTokens ?? 246_840 } }) });
    }
    if (url.endsWith("/out/picture.png")) return new Response(new Uint8Array(files.png), { headers: { "content-type": "image/jpeg" } });
    if (url.endsWith("/out/clip.mp4")) return new Response(new Uint8Array(files.mp4), { headers: { "content-type": "video/mp4" } });
    return json({ error: { code: "NotFound", message: url } }, 404);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = real;
  };
}

async function finish(assetId: string) {
  await submitGeneration(assetId, false);
  await pollGeneration(assetId, 0);
  return db.generatedAsset.findUniqueOrThrow({ where: { id: assetId } });
}

describe("BytePlus: generation, its own balance, rates, alerts and reports", () => {
  let storage: string;
  let admin: Principal;
  let restore: () => void;
  let files: { png: Buffer; mp4: Buffer };
  const saved = { provider: process.env.GENERATION_PROVIDER, key: process.env.BYTEPLUS_API_KEY, base: process.env.BYTEPLUS_BASE_URL };

  before(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "byteplus-"));
    process.env.STORAGE_DIR = storage;
    process.env.GENERATION_PROVIDER = "byteplus";
    process.env.BYTEPLUS_API_KEY = "test-key-not-real";
    process.env.BYTEPLUS_BASE_URL = BASE;
    resetEnvCache();
    files = { png: await readFile(path.join("public", "showcase", "tari-poster.jpg")), mp4: await readFile(path.join("public", "showcase", "tari-spot-5s.mp4")) };
    restore = stubModelArk(files);
    const { user } = await makeUser({ isPlatformAdmin: true });
    admin = { userId: user.id, organizationId: null, role: "SUPER_ADMIN", extraPermissions: [], enabledModules: new Set(), mfa: true };
  });
  after(async () => {
    restore();
    process.env.GENERATION_PROVIDER = saved.provider ?? "simulator";
    if (saved.key === undefined) delete process.env.BYTEPLUS_API_KEY;
    else process.env.BYTEPLUS_API_KEY = saved.key;
    if (saved.base === undefined) delete process.env.BYTEPLUS_BASE_URL;
    else process.env.BYTEPLUS_BASE_URL = saved.base;
    resetEnvCache();
    await rm(storage, { recursive: true, force: true });
  });

  async function tenant() {
    const org = await makeOrg({ plan: "STARTER" });
    const { user } = await makeUser();
    await addMember(user.id, org.id, "OWNER");
    for (const moduleKey of MODULE_KEYS) {
      await db.organizationModule.upsert({ where: { organizationId_moduleKey: { organizationId: org.id, moduleKey } }, create: { organizationId: org.id, moduleKey, enabled: true }, update: {} });
    }
    await db.$transaction((tx) => grantCredits(tx, { organizationId: org.id, credits: 500, grantKey: `test:${org.id}:${Math.random()}`, note: "test" }));
    return { org, user };
  }

  it("makes a picture and a video on BytePlus, and costs each to the BytePlus balance only", async () => {
    await saveBytePlusPrices(admin, { imageUsd: 0.04, videoUsdPerMTok: 2 });
    assert.equal((await getBytePlusPrices()).custom, true);
    const t = await tenant();
    const hfBefore = await providerBalance("HIGGSFIELD");
    const bpBefore = await providerBalance("BYTEPLUS");

    const picture = await requestGeneration({ organizationId: t.org.id, userId: t.user.id, mode: "image", prompt: "A tea stall at dawn in Nairobi", aspectRatio: "9:16" });
    const done = await finish(picture.id);
    assert.equal(done.status, "READY", done.error ?? "");
    assert.ok(done.externalRequestId?.startsWith("bpimg:"));
    const imageCall = calls.find((c) => c.url.endsWith("/images/generations"))!;
    assert.equal((imageCall.body as { size: string }).size, "1440x2560", "Seedream gets the shape as pixels");
    assert.equal(done.providerUsdMicros, 40_000, "a picture at the per-picture rate");

    const clip = await requestGeneration({ organizationId: t.org.id, userId: t.user.id, mode: "video", prompt: "A matatu pulls away at dusk", aspectRatio: "16:9", seconds: 5 });
    const doneClip = await finish(clip.id);
    assert.equal(doneClip.status, "READY", doneClip.error ?? "");
    assert.ok(doneClip.externalRequestId?.startsWith("bpvid:"));
    assert.equal(doneClip.providerUsdMicros, 493_680, "246,840 tokens at US$2 a million");

    const usage = await db.providerCreditLedger.findMany({ where: { assetId: { in: [picture.id, clip.id] } }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(usage.map((u) => [u.provider, u.kind, u.milliCredits]), [
      ["BYTEPLUS", "USAGE", -40],
      ["BYTEPLUS", "USAGE", -494],
    ]);
    assert.match(usage[1]!.note ?? "", /246,840 tokens/);
    const bpAfter = await providerBalance("BYTEPLUS");
    assert.equal(Math.round((bpBefore.credits - bpAfter.credits) * 1000), 534, "US$0.534 drawn from BytePlus");
    assert.equal((await providerBalance("HIGGSFIELD")).milliCredits, hfBefore.milliCredits, "Higgsfield's balance is untouched");

    // A redelivered poll books nothing twice.
    await pollGeneration(clip.id, 1);
    assert.equal(await db.providerCreditLedger.count({ where: { assetId: clip.id } }), 1);

    const report = await usageReport(1, new Date(), "BYTEPLUS");
    assert.ok(report.totals.providerCredits >= 0.534 - 1e-9, "the BytePlus report shows its spend");
    assert.ok(report.organizations.some((o) => o.organizationId === t.org.id));
  });

  it("estimates a video's tokens when the task reports none", async () => {
    restore();
    restore = stubModelArk(files, { videoTokens: null });
    const t = await tenant();
    const clip = await requestGeneration({ organizationId: t.org.id, userId: t.user.id, mode: "video", prompt: "A runner on the Ngong road", aspectRatio: "16:9", seconds: 5 });
    const done = await finish(clip.id);
    assert.equal(done.status, "READY");
    const row = await db.providerCreditLedger.findUniqueOrThrow({ where: { assetId: clip.id } });
    assert.match(row.note ?? "", /estimated from size and length/);
    assert.ok(row.milliCredits < 0);
    restore();
    restore = stubModelArk(files);
  });

  it("keeps BytePlus top-ups in dollars that never lapse, matches the console, and alerts on its own levels", async () => {
    const start = await providerBalance("BYTEPLUS");
    const after = await recordTopUp(admin, { ledger: "BYTEPLUS", credits: 50, note: "BytePlus order 1" });
    assert.equal(Math.round((after.credits - start.credits) * 100), 5000);
    const topup = await db.providerCreditLedger.findFirstOrThrow({ where: { provider: "BYTEPLUS", kind: "TOPUP" }, orderBy: { createdAt: "desc" } });
    assert.equal(topup.expiresAt, null, "BytePlus money does not expire");
    assert.equal(topup.usdMicros, 50_000_000);

    const hfStart = await providerBalance("HIGGSFIELD");
    await adjustProviderCredits(admin, { ledger: "BYTEPLUS", credits: -1.25, note: "matched the BytePlus console" });
    assert.equal(Math.round(((await providerBalance("BYTEPLUS")).credits - after.credits) * 100), -125);
    assert.equal((await providerBalance("HIGGSFIELD")).milliCredits, hfStart.milliCredits, "an adjustment stays on its ledger");
    const moves = await recentLedgerMoves(undefined, "BYTEPLUS");
    assert.ok(moves.items.every((m) => m.kind !== "USAGE") && moves.items.some((m) => m.note === "matched the BytePlus console"));
    assert.ok((await recentLedgerMoves(undefined, "HIGGSFIELD")).items.every((m) => m.note !== "matched the BytePlus console"));

    // A BytePlus low-balance level above the balance fires one BytePlus alert, once.
    const budget = await getBudget();
    const level = Math.ceil((await providerBalance("BYTEPLUS")).credits) + 100;
    await saveBudget(admin, { ...budget, bytePlusLowBalanceUsd: level, lowBalanceCredits: null, monthlyCredits: null, bytePlusMonthlyUsd: null, textMonthlyUsd: null });
    const fired = await checkAiBudgets();
    assert.ok(fired.includes("byteplus-low"), JSON.stringify(fired));
    assert.ok(!(await checkAiBudgets()).includes("byteplus-low"), "once until a top-up lifts it");
    const note = await db.notification.findFirst({ where: { kind: "ai.credits_low", userId: admin.userId }, orderBy: { createdAt: "desc" } });
    assert.match(note?.title ?? "", /^BytePlus balance is low: about US\$/);
    assert.equal(note?.href, "/platform/ai?ledger=byteplus");

    assert.equal(await alertProviderOutOfCredits("BytePlus refused the request (403).", "BYTEPLUS"), true);
    assert.equal(await alertProviderOutOfCredits("BytePlus refused the request (403).", "BYTEPLUS"), false, "once a day");
    await saveBudget(admin, budget);

    const bad = await rejection(() => saveBytePlusPrices(admin, { imageUsd: -1, videoUsdPerMTok: 2 }));
    assert.ok(bad, "a negative rate is refused");
    const notAdmin = await rejection(() => saveBytePlusPrices({ ...admin, role: "OWNER", organizationId: "x" }, { imageUsd: 0.03, videoUsdPerMTok: 2 }));
    assert.match(String((notAdmin as Error).message), /platform admins/);
  });
});
