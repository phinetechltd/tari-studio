import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import type { Principal } from "@/lib/rbac";
import { providerBalance } from "@/server/ai-credits";
import { chargeMissedRenders, missedRenders } from "@/server/cost-catchup";

import { makeOrg, makeUser, rejection } from "./_helpers";

/**
 * Finished Higgsfield videos whose estimate came back as a price list in words were never taken off the
 * balance. The catch-up prices each from Higgsfield's own estimate (stubbed here) and books it once.
 */
describe("charging finished Higgsfield renders that never reduced the balance", () => {
  const saved = process.env.HF_CREDENTIALS;
  const real = globalThis.fetch;
  const asked: string[] = [];

  before(() => {
    process.env.HF_CREDENTIALS = "test-key:test-secret";
    resetEnvCache();
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://api.higgsfield.ai/estimate/")) return real(input, init);
      asked.push(url);
      const body = JSON.parse(String(init?.body ?? "{}")) as { duration?: number; resolution?: string };
      void body;
      return new Response(
        JSON.stringify({ type: "description", pricing_description: "Standard self-serve rates in USD per video second: 480p: $0.0375; 720p: $0.0750; 1080p: $0.1500. Total price = selected rate × output duration in seconds." }),
        { headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
  });
  after(() => {
    globalThis.fetch = real;
    if (saved === undefined) delete process.env.HF_CREDENTIALS;
    else process.env.HF_CREDENTIALS = saved;
    resetEnvCache();
  });

  it("prices each missed video from Higgsfield's rate for its length and books it once", async () => {
    const org = await makeOrg();
    const { user } = await makeUser({ isPlatformAdmin: true });
    const admin: Principal = { userId: user.id, organizationId: null, role: "SUPER_ADMIN", extraPermissions: [], enabledModules: new Set(), mfa: true };
    const stamp = Date.now();
    const video = await db.generatedAsset.create({
      data: {
        organizationId: org.id,
        status: "READY",
        mediaType: "VIDEO",
        model: "alibaba/wan-3.0/text-to-video",
        modelKey: "seedance-2.5",
        prompt: "A matatu at dusk",
        requestId: `gen_test_${stamp}`,
        externalRequestId: `hf-test-${stamp}`,
        createdById: user.id,
        durationSeconds: 10,
        aspectRatio: "9:16",
        readyAt: new Date(),
        storageKey: "assets/x.mp4",
      },
    });
    assert.ok((await missedRenders(2000)).some((r) => r.id === video.id), "it is listed as missed");

    const before = await providerBalance("HIGGSFIELD");
    const out = await chargeMissedRenders(admin);
    assert.ok(out.charged >= 1);
    const row = await db.providerCreditLedger.findUniqueOrThrow({ where: { assetId: video.id } });
    assert.equal(row.kind, "USAGE");
    assert.equal(row.usdMicros, -750_000, "10 s at the 720p rate of $0.075 a second");
    assert.ok(row.milliCredits < 0);
    assert.match(row.note ?? "", /Charged later/);
    const after = await providerBalance("HIGGSFIELD");
    assert.ok(after.milliCredits <= before.milliCredits + row.milliCredits, "the balance went down");
    assert.ok(asked.some((u) => u.includes("/estimate/")));

    assert.ok(!(await missedRenders(2000)).some((r) => r.id === video.id), "no longer missed");
    const again = await chargeMissedRenders(admin);
    assert.equal(await db.providerCreditLedger.count({ where: { assetId: video.id } }), 1, "booked once");
    void again;

    const notAdmin = await rejection(() => chargeMissedRenders({ ...admin, role: "OWNER", organizationId: org.id }));
    assert.match(String((notAdmin as Error).message), /platform admins/);
  });
});
