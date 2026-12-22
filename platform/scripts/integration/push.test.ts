import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { db } from "@/lib/db";
import { notify } from "@/server/notify";
import { listSubscriptions, MAX_DEVICES, pushPublicKey, queuePush, removeSubscription, saveSubscription, sendPush } from "@/server/web-push";

import { addMember, makeOrg, makeUser, uid } from "./_helpers";

const sub = (over: Partial<{ endpoint: string; label: string }> = {}) => ({
  endpoint: over.endpoint ?? `https://push.example.test/${uid()}`,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
  ...(over.label !== undefined ? { label: over.label } : {}),
});

/** A transport that answers like a push service would, recording what was sent. */
function fakeTransport(status: (endpoint: string) => number) {
  const sent: Array<{ endpoint: string; payload: string }> = [];
  const transport = (async (target: { endpoint: string }, payload?: string | Buffer | null) => {
    const code = status(target.endpoint);
    if (code >= 400) throw Object.assign(new Error(`push service said ${code}`), { statusCode: code });
    sent.push({ endpoint: target.endpoint, payload: String(payload) });
    return { statusCode: code, body: "", headers: {} };
  }) as unknown as Parameters<typeof sendPush>[2];
  return { transport, sent };
}

describe("push notifications (installed app)", () => {
  it("makes the server key once and keeps it", async () => {
    const a = await pushPublicKey();
    const b = await pushPublicKey();
    assert.ok(a && a.length > 40, "a VAPID public key");
    assert.equal(a, b);
    const row = await db.platformSetting.findUniqueOrThrow({ where: { key: "webPushVapid" } });
    assert.ok(row.cipherText && !row.cipherText.includes(a!), "stored encrypted, not in the clear");
  });

  it("saves a phone, moves an endpoint to whoever subscribes it, and keeps the label", async () => {
    const { user: ann } = await makeUser();
    const { user: ben } = await makeUser();
    const phone = sub({ label: "Android · Chrome (app)" });
    await saveSubscription(ann.id, phone);
    assert.equal((await listSubscriptions(ann.id)).length, 1);

    // The same phone, now signed in as Ben, without a label (the worker's renewal sends none).
    const { label: _drop, ...noLabel } = phone;
    await saveSubscription(ben.id, noLabel);
    assert.equal((await listSubscriptions(ann.id)).length, 0, "Ann no longer gets this phone's pushes");
    const [moved] = await listSubscriptions(ben.id);
    assert.equal(moved?.label, "Android · Chrome (app)", "label kept when none is sent");
  });

  it("refuses addresses that are not secure push endpoints", async () => {
    const { user } = await makeUser();
    await assert.rejects(saveSubscription(user.id, sub({ endpoint: "http://push.example.test/x" })));
    await assert.rejects(saveSubscription(user.id, { endpoint: "https://push.example.test/x" }));
  });

  it("keeps at most MAX_DEVICES per person, dropping the oldest", async () => {
    const { user } = await makeUser();
    const first = sub();
    await saveSubscription(user.id, first);
    for (let i = 0; i < MAX_DEVICES; i++) await saveSubscription(user.id, sub());
    const list = await listSubscriptions(user.id);
    assert.equal(list.length, MAX_DEVICES);
    assert.ok(!list.some((d) => d.endpoint === first.endpoint), "the oldest went");
  });

  it("removes only the person's own device", async () => {
    const { user: ann } = await makeUser();
    const { user: eve } = await makeUser();
    const phone = sub();
    await saveSubscription(ann.id, phone);
    await removeSubscription(eve.id, phone.endpoint);
    assert.equal((await listSubscriptions(ann.id)).length, 1, "someone else cannot remove it");
    await removeSubscription(ann.id, phone.endpoint);
    assert.equal((await listSubscriptions(ann.id)).length, 0);
  });

  it("sends to every device, drops gone ones, keeps failing ones, and only links on this site", async () => {
    const { user } = await makeUser();
    const ok = sub();
    const gone = sub();
    const flaky = sub();
    for (const s of [ok, gone, flaky]) await saveSubscription(user.id, s);
    const { transport, sent } = fakeTransport((e) => (e === gone.endpoint ? 410 : e === flaky.endpoint ? 500 : 201));

    const result = await sendPush([user.id], { title: "Your video is ready", body: "Sunset promo", href: "//evil.example/steal", tag: "generation.ready" }, transport);
    assert.deepEqual(result, { sent: 1, removed: 1, failed: 1 });
    const payload = JSON.parse(sent[0]!.payload) as { title: string; href: string; tag: string };
    assert.equal(payload.title, "Your video is ready");
    assert.equal(payload.href, "/app", "a protocol-relative link is another site; replaced");
    assert.equal(payload.tag, "generation.ready");

    const left = await listSubscriptions(user.id);
    assert.deepEqual(left.map((d) => d.endpoint).sort(), [ok.endpoint, flaky.endpoint].sort());
    assert.ok(left.find((d) => d.endpoint === ok.endpoint)?.lastUsedAt, "delivery time recorded");
    assert.equal(left.find((d) => d.endpoint === flaky.endpoint)?.lastUsedAt, null);
  });

  it("queues a push only when someone has a phone subscribed, once per notification", async () => {
    const { user: quiet } = await makeUser();
    const key = `push.send:test:${uid()}`;
    assert.equal(await queuePush([quiet.id], { title: "Hello" }, { dedupeKey: key }), false);
    assert.equal(await db.job.count({ where: { dedupeKey: key } }), 0, "no job for people without a phone");

    const { user: phoneUser } = await makeUser();
    await saveSubscription(phoneUser.id, sub());
    assert.equal(await queuePush([quiet.id, phoneUser.id], { title: "Hello", href: "/app/orders" }, { dedupeKey: key }), true);
    await queuePush([quiet.id, phoneUser.id], { title: "Hello" }, { dedupeKey: key });
    const jobs = await db.job.findMany({ where: { dedupeKey: key } });
    assert.equal(jobs.length, 1, "the same notification is pushed once");
    assert.equal(jobs[0]!.type, "push.send");
    assert.deepEqual((jobs[0]!.payload as { userIds: string[] }).userIds, [quiet.id, phoneUser.id]);
  });

  it("every bell notification is also queued as a push for subscribed people", async () => {
    const org = await makeOrg();
    const { user: owner } = await makeUser();
    await addMember(owner.id, org.id, "OWNER");
    await saveSubscription(owner.id, sub());

    await notify({ event: "billing.renewal_failed", organizationId: org.id, title: "We could not renew your plan", body: "Your card was declined.", href: "/billing" });
    const bell = await db.notification.findFirstOrThrow({ where: { organizationId: org.id, userId: owner.id } });
    const job = await db.job.findFirstOrThrow({ where: { dedupeKey: `push.send:${bell.id}` } });
    const payload = job.payload as { userIds: string[]; title: string; href: string; tag: string };
    assert.ok(payload.userIds.includes(owner.id));
    assert.equal(payload.title, "We could not renew your plan");
    assert.equal(payload.href, "/billing");
    assert.equal(payload.tag, "billing.renewal_failed");
    assert.equal(job.organizationId, org.id);
  });

  it("a notification to people without phones queues nothing", async () => {
    const org = await makeOrg();
    const { user: owner } = await makeUser();
    await addMember(owner.id, org.id, "OWNER");
    await notify({ event: "billing.renewal_failed", organizationId: org.id, title: "Renewal failed" });
    const bell = await db.notification.findFirstOrThrow({ where: { organizationId: org.id, userId: owner.id } });
    assert.equal(await db.job.count({ where: { dedupeKey: `push.send:${bell.id}` } }), 0);
  });
});
