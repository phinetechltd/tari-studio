import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { refreshPlatformConfig } from "@/lib/platform-config";
import type { Principal } from "@/lib/rbac";
import { aiStatus } from "@/server/ai";
import { resolveGateway, saveGateway } from "@/server/gateways";
import { platformSettingsStatus, savePlatformSettings } from "@/server/platform-settings";
import { getPricing } from "@/server/pricing-store";
import { paymentMethods, payForCredits } from "@/server/subscriptions";

import { makeOrg, makeUser, rejection } from "./_helpers";

/** The settings this file writes; removed afterwards so other files see the pinned test env. */
const TOUCHED = ["ANTHROPIC_API_KEY", "AI_MODEL", "META_APP_ID", "PAYMENT_PROVIDER", "PAYSTACK_PROVIDER"];

describe("platform admin deployment settings", () => {
  let admin: Principal;

  before(async () => {
    await db.platformSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    const { user } = await makeUser({ isPlatformAdmin: true });
    admin = { userId: user.id, organizationId: null, role: "SUPER_ADMIN", extraPermissions: [], enabledModules: new Set(), mfa: true };
  });
  after(async () => {
    await db.platformSetting.deleteMany({ where: { key: { in: TOUCHED } } });
    await db.$disconnect();
  });

  it("stores a Claude key sealed, applies it over the .env, and never returns it", async () => {
    const key = "sk-ant-api03-integration-test-key-9876";
    await savePlatformSettings(admin, { ANTHROPIC_API_KEY: key, AI_MODEL: "claude-sonnet-5" });

    const row = await db.platformSetting.findUniqueOrThrow({ where: { key: "ANTHROPIC_API_KEY" } });
    assert.equal(row.value, null, "a secret is never stored as plain text");
    assert.ok(row.cipherText && !row.cipherText.includes("integration-test-key"));

    await refreshPlatformConfig(true);
    assert.equal(env().ANTHROPIC_API_KEY, key, "env() serves the dashboard value");
    assert.equal(env().AI_MODEL, "claude-sonnet-5");

    const status = await platformSettingsStatus();
    const shown = status.settings.find((s) => s.key === "ANTHROPIC_API_KEY")!;
    assert.equal(shown.source, "dashboard");
    assert.equal(shown.value, "••••••••9876");
    assert.ok(!JSON.stringify(status).includes(key), "the status never carries the key");
  });

  it("refuses an agency's own AI key: platform-managed AI only", async () => {
    const org = await makeOrg();
    const denied = await rejection(() => saveGateway(org.id, "ai", { provider: "anthropic", apiKey: "sk-ant-api03-agency-own-key-5555" }));
    assert.match(String((denied as Error).message), /managed by .*PRODUCT_NAME|managed by the platform|managed by/);
    // A row an older version stored is left in place but never honoured again:
    // resolveGateway no longer knows the "ai" gateway, so nothing reads it.
    const own = await db.setting.findFirst({ where: { organizationId: org.id, key: "gateway:ai" } });
    assert.equal(own, null, "no new agency AI row may be written");
  });

  it("keeps a secret when the field is left blank, and falls back to the .env when it is removed", async () => {
    await savePlatformSettings(admin, { ANTHROPIC_API_KEY: "" });
    await refreshPlatformConfig(true);
    assert.equal(env().ANTHROPIC_API_KEY, "sk-ant-api03-integration-test-key-9876");

    await savePlatformSettings(admin, { ANTHROPIC_API_KEY: null, AI_MODEL: "" });
    await refreshPlatformConfig(true);
    assert.equal(env().ANTHROPIC_API_KEY || "", process.env.ANTHROPIC_API_KEY ?? "", "back to the .env value");
    assert.equal(await db.platformSetting.count({ where: { key: { in: ["ANTHROPIC_API_KEY", "AI_MODEL"] } } }), 0);
    assert.equal(aiStatus().chain[0]?.provider, "fixtures", "the test run's pinned provider is untouched");
  });

  it("lets an admin switch the M-Pesa prompt off: Paystack (which offers M-Pesa) stays, and both cannot be off", async () => {
    try {
      await savePlatformSettings(admin, { PAYMENT_PROVIDER: "off" });
      await refreshPlatformConfig(true);
      assert.deepEqual(paymentMethods(), { paystack: true, mpesa: false, usd: false });

      const org = await makeOrg();
      const { user } = await makeUser();
      const pack = (await getPricing()).packs[0]!;
      const prompt = await rejection(() => payForCredits({ organizationId: org.id, userId: user.id }, pack.key, { method: "MPESA", phone: "0712345678" }));
      assert.equal((prompt as { code?: string }).code, "METHOD_UNAVAILABLE");
      assert.match((prompt as Error).message, /Paystack/);
      const checkout = await payForCredits({ organizationId: org.id, userId: user.id }, pack.key, { method: "PAYSTACK", email: "owner@example.co.ke" });
      assert.equal(checkout.kind, "checkout", "Paystack still takes the payment");

      const both = await rejection(() => savePlatformSettings(admin, { PAYSTACK_PROVIDER: "off" }));
      assert.match((both as Error).message, /cannot both be off/);
    } finally {
      await savePlatformSettings(admin, { PAYMENT_PROVIDER: null });
      await refreshPlatformConfig(true);
    }
    assert.equal(paymentMethods().mpesa, true, "back on once the setting is removed");
  });

  it("refuses values the providers would not accept, and anything from a non-admin", async () => {
    const badProvider = await rejection(() => savePlatformSettings(admin, { AI_PROVIDER: "gpt" }));
    assert.match(String((badProvider as Error).message), /must be one of/);
    const badVersion = await rejection(() => savePlatformSettings(admin, { META_GRAPH_VERSION: "latest" }));
    assert.match(String((badVersion as Error).message), /would not work/);
    const unknown = await rejection(() => savePlatformSettings(admin, { DATABASE_URL: "postgresql://evil" }));
    assert.match(String((unknown as Error).message), /Unknown setting/);
    const owner = { ...admin, role: "OWNER" as const, organizationId: "org" };
    const denied = await rejection(() => savePlatformSettings(owner, { META_APP_ID: "123" }));
    assert.match(String((denied as Error).message), /Only platform admins/);
  });
});
