import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { simulateCheckout } from "@/lib/payments/paystack";
import { DEFAULT_PRICING, planPriceCents } from "@/lib/pricing";
import { settleIntent } from "@/server/payments";
import { listPayments, organizationBilling, paymentsCsv } from "@/server/platform-admin";
import { payForCredits, payForPlan, renewDuePlans, subscriptionView } from "@/server/subscriptions";
import { POST as webhook } from "@/app/api/webhooks/paystack/route";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

const SECRET = "sk_test_usd_suite";

async function tenant() {
  const org = await makeOrg({ plan: "TRIAL" });
  const { user } = await makeUser();
  await addMember(user.id, org.id, "OWNER");
  return { organizationId: org.id, userId: user.id };
}

function usd(on: boolean) {
  process.env.PAYSTACK_USD_ENABLED = on ? "true" : "false";
  resetEnvCache();
}

async function deliver(event: unknown, secret = SECRET) {
  const raw = JSON.stringify(event);
  const signature = crypto.createHmac("sha512", secret).update(raw).digest("hex");
  return webhook(
    new Request("http://localhost/api/webhooks/paystack", { method: "POST", body: raw, headers: { "x-paystack-signature": signature, "content-type": "application/json" } }) as never,
    { params: Promise.resolve({}) } as never,
  );
}

describe("dollar payments, refunds and disputes", () => {
  before(() => {
    process.env.PAYSTACK_SECRET_KEY = SECRET;
    usd(true);
  });
  after(async () => {
    usd(false);
    delete process.env.PAYSTACK_SECRET_KEY;
    resetEnvCache();
    await db.$disconnect();
  });

  it("refuses dollars while they are switched off, and by M-Pesa always", async () => {
    const t = await tenant();
    usd(false);
    const off = await rejection(() => payForCredits(t, DEFAULT_PRICING.packs[0]!.key, { method: "PAYSTACK", email: "a@example.test", currency: "USD" }));
    assert.ok(off instanceof ApiError);
    assert.equal(off.status, 409);
    usd(true);
    const mpesa = await rejection(() => payForCredits(t, DEFAULT_PRICING.packs[0]!.key, { method: "MPESA", phone: "0712345678", currency: "USD" }));
    assert.ok(mpesa instanceof ApiError);
    assert.equal(mpesa.status, 422);
  });

  it("charges, renews and reports a plan in dollars, apart from shillings", async () => {
    const t = await tenant();
    const pay = await payForPlan(t, "PRO", "MONTHLY", { method: "PAYSTACK", email: "us@example.test", currency: "USD" });
    const intent = await db.paymentIntent.findUniqueOrThrow({ where: { id: pay.intentId } });
    const price = planPriceCents(DEFAULT_PRICING, "PRO", "MONTHLY", "USD");
    assert.equal(intent.currency, "USD");
    assert.equal(intent.amountCents, price);
    simulateCheckout(intent.providerRef!, "success");
    assert.equal((await settleIntent(intent.id)).status, "SUCCEEDED");

    const sub = await db.subscription.findUniqueOrThrow({ where: { organizationId: t.organizationId } });
    assert.equal(sub.currency, "USD");
    assert.equal(subscriptionView(sub).currency, "USD");

    await db.subscription.update({ where: { id: sub.id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
    await renewDuePlans();
    const renewal = await db.paymentIntent.findFirstOrThrow({ where: { organizationId: t.organizationId, automatic: true } });
    assert.equal(renewal.currency, "USD");
    assert.equal(renewal.amountCents, price);

    const list = await listPayments({ org: t.organizationId });
    assert.equal(list.collectedCents, 0, "dollars are not counted as shillings");
    assert.equal(list.collectedUsdCents, price * 2);
    const org = await organizationBilling(t.organizationId);
    assert.equal(org.paidTotalUsdCents, price * 2);
    assert.match(await paymentsCsv({ org: t.organizationId }), /"USD"/);
  });

  it("does not apply a live success with a wrong or missing amount or currency", async () => {
    const real = globalThis.fetch;
    try {
      for (const data of [{ amount: 100, currency: "USD" }, { amount: 5000, currency: "KES" }, { currency: "USD" }, { amount: 5000 }]) {
        const t = await tenant();
        const intent = await db.paymentIntent.create({
          data: { organizationId: t.organizationId, purpose: "CREDITS", credits: 40, provider: "PAYSTACK", providerRef: `CREDIT-${crypto.randomBytes(8).toString("hex")}`, amountCents: 5000, currency: "USD", status: "PROCESSING" },
        });
        globalThis.fetch = (async () => Response.json({ status: true, data: { status: "success", id: 1, channel: "card", ...data } })) as typeof fetch;
        const settled = await settleIntent(intent.id);
        assert.equal(settled.status, "FAILED", JSON.stringify(data));
        assert.equal(await db.tokenLedger.count({ where: { paymentIntentId: intent.id } }), 0, "no credits were given");
      }
    } finally {
      globalThis.fetch = real;
    }
  });

  it("tells the admins about refunds and disputes once, and ignores unsigned ones", async () => {
    const { user: admin } = await makeUser({ isPlatformAdmin: true });
    const t = await tenant();
    const ref = `PLAN-${crypto.randomBytes(8).toString("hex")}`.toUpperCase();
    const intent = await db.paymentIntent.create({
      data: { organizationId: t.organizationId, purpose: "CREDITS", credits: 40, provider: "PAYSTACK", providerRef: ref, amountCents: 5000, currency: "USD", status: "SUCCEEDED" },
    });
    const alerts = () => db.notification.count({ where: { userId: admin.id, href: `/platform/payments/${intent.id}` } });
    const dispute = { event: "charge.dispute.create", data: { id: 1, transaction: { reference: ref } } };

    assert.equal((await deliver(dispute, "sk_test_wrong")).status, 401);
    assert.equal(await alerts(), 0);
    assert.equal((await deliver(dispute)).status, 200);
    assert.equal((await deliver(dispute)).status, 200);
    assert.equal(await alerts(), 1, "a repeated delivery does not alert twice");
    assert.equal((await deliver({ event: "refund.processed", data: { transaction_reference: ref } })).status, 200);
    assert.equal(await alerts(), 2);
    assert.equal(await db.auditLog.count({ where: { action: "PAYMENT_REVERSAL", entityId: intent.id } }), 2);
    assert.equal((await db.paymentIntent.findUniqueOrThrow({ where: { id: intent.id } })).status, "SUCCEEDED", "a person decides what happens next");
  });
});
