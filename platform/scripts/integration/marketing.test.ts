import assert from "node:assert/strict";
import { describe, it } from "node:test";

import ExcelJS from "exceljs";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { outbox } from "@/server/email";
import { DeferJob } from "@/server/jobs";
import { audienceCount, cancelCampaign, contactForToken, createCampaign, processCampaign, runCampaignJob, unsubscribe } from "@/server/marketing-campaigns";
import { createContact, DEFAULT_SETTINGS, exportContacts, importContacts, saveMarketingSettings } from "@/server/marketing-contacts";
import { readSheets } from "@/server/marketing-excel";
import { createTemplate, readImage, uploadImage, updateTemplate } from "@/server/marketing-templates";
import { parseContactSheets } from "@/lib/marketing-import";

import { makeUser, principal, rejection, uid } from "./_helpers";

async function admin() {
  const { user } = await makeUser({ isPlatformAdmin: true });
  return principal({ role: "SUPER_ADMIN", userId: user.id, organizationId: null, mfa: true });
}

/** A workbook shaped like the real leads file: Master, Leads to enrich, Industry bodies, Notes. */
async function leadsWorkbook(tag: string): Promise<File> {
  const wb = new ExcelJS.Workbook();
  const master = wb.addWorksheet("Master");
  master.addRow(["#", "Company", "Category", "Segment", "Email", "Phone", "Address", "Website / source", "Notes"]);
  master.addRow([1, `Ace Autos ${tag}`, "Automotive", "Car dealer", `info@ace-${tag}.co.ke`, "0713 155 155", "Ngong Rd", "ace.co.ke", null]);
  master.addRow([2, `Bright School ${tag}`, "Education", "Primary school", `head@bright-${tag}.ac.ke; office@bright-${tag}.ac.ke`, null, "Kiambu", null, "Webmail"]);
  master.addRow([3, `Safari Co ${tag}`, "Tourism & travel", "Safari operator", `INFO@SAFARI-${tag}.COM`, null, null, null, null]);
  const enrich = wb.addWorksheet("Leads to enrich");
  enrich.addRow(["Company", "Segment", "Found via", "Email", "Phone", "Website", "Status"]);
  enrich.addRow([`Tabala ${tag}`, "Digital marketing", "truehost.co.ke", null, null, null, "Contact details not yet verified"]);
  const bodies = wb.addWorksheet("Industry bodies");
  bodies.addRow(["Body", "Role", "Email", "Phone", "Address / notes", "Source"]);
  bodies.addRow([`PRSK ${tag}`, "PR association", `admin@prsk-${tag}.co.ke; prsk@prsk-${tag}.co.ke`, "0741 753 242", "Galana Rd", "prsk.co.ke/contact"]);
  const notes = wb.addWorksheet("Notes");
  notes.addRow(["Item", "Detail"]);
  notes.addRow(["Purpose", "Prospect list"]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new File([buf], "leads.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const content = { subject: "Hello {{company|there}}", preheader: "Ads in minutes", heroImage: "/showcase/tari-ad-24s.jpg", body: "## Hi {{company}}\n\nWe make ads.\n\n[button: Start free](/signup)" };

describe("marketing email (platform admins)", () => {
  it("checks a workbook without saving, imports it, and updates on a second import without re-subscribing anyone", async () => {
    const p = await admin();
    const tag = uid();
    const dry = await importContacts(p, await leadsWorkbook(tag), { dryRun: true });
    assert.equal(dry.created, 5);
    assert.equal(dry.withoutEmail, 1);
    assert.deepEqual(dry.skippedSheets, ["Notes"]);
    assert.equal(await db.marketingContact.count({ where: { company: { endsWith: tag } } }), 0, "a check saves nothing");

    const done = await importContacts(p, await leadsWorkbook(tag), { dryRun: false });
    assert.equal(done.created, 5);
    const school = await db.marketingContact.findUniqueOrThrow({ where: { email: `head@bright-${tag}.ac.ke` } });
    assert.deepEqual(school.otherEmails, [`office@bright-${tag}.ac.ke`]);
    assert.equal((await db.marketingContact.findUniqueOrThrow({ where: { email: `info@safari-${tag}.com` } })).company, `Safari Co ${tag}`, "addresses are lower-cased");
    const prsk = await db.marketingContact.findUniqueOrThrow({ where: { email: `admin@prsk-${tag}.co.ke` } });
    assert.deepEqual(prsk.tags, ["Industry bodies"]);
    assert.equal(prsk.segment, "PR association");
    assert.ok(prsk.unsubscribeToken.length >= 20);

    await db.marketingContact.update({ where: { id: school.id }, data: { status: "UNSUBSCRIBED" } });
    const again = await importContacts(p, await leadsWorkbook(tag), { dryRun: false });
    assert.equal(again.created, 0);
    assert.equal(again.unchanged + again.updated, 5);
    assert.equal(again.suppressedKept, 1);
    assert.equal((await db.marketingContact.findUniqueOrThrow({ where: { id: school.id } })).status, "UNSUBSCRIBED", "importing never re-subscribes");
  });

  it("exports a workbook that reads back with the same contacts and statuses", async () => {
    const p = await admin();
    const tag = uid();
    await importContacts(p, await leadsWorkbook(tag), { dryRun: false });
    await db.marketingContact.update({ where: { email: `info@ace-${tag}.co.ke` }, data: { status: "UNSUBSCRIBED" } });
    const { buffer, count } = await exportContacts(p, { q: tag });
    assert.equal(count, 5);
    const parsed = parseContactSheets(await readSheets(new File([new Uint8Array(buffer)], "export.xlsx")));
    assert.equal(parsed.contacts.length, 5);
    assert.equal(parsed.contacts.find((c) => c.email === `info@ace-${tag}.co.ke`)?.suppressed, "UNSUBSCRIBED");
    assert.equal(await db.auditLog.count({ where: { action: "MARKETING_EXPORT", userId: p.userId } }), 1, "exports are audited");
  });

  it("sends a bulk campaign in paced batches, skips anyone who unsubscribes meanwhile, and finishes", async () => {
    const p = await admin();
    const tag = uid();
    await importContacts(p, await leadsWorkbook(tag), { dryRun: false });
    await db.marketingContact.updateMany({ where: { company: { endsWith: tag } }, data: { tags: { push: tag } } });
    await saveMarketingSettings(p, { ...DEFAULT_SETTINGS, perMinute: 2 });
    try {
      const audience = { type: "filter" as const, categories: [], tags: [tag] };
      assert.equal((await audienceCount(audience)).count, 4, "the contact without an email is left out");
      const template = await createTemplate(p, { name: `T ${tag}`, ...content });
      const { id, total } = await createCampaign(p, { templateId: template.id, content, audience });
      assert.equal(total, 4);
      await updateTemplate(p, template.id, { name: "Changed", ...content, subject: "Changed subject" });

      const before = outbox.length;
      // First batch through the worker's handler: 2 sent, 2 left, so the job comes back in a minute.
      await assert.rejects(runCampaignJob(id), (e: unknown) => e instanceof DeferJob, "more left: the job comes back in a minute");
      assert.equal((await db.marketingCampaign.findUniqueOrThrow({ where: { id } })).status, "SENDING");
      const mail = outbox.slice(before);
      assert.equal(mail.length, 2);
      assert.ok(mail.every((m) => m.subject.startsWith("Hello ") && m.subject.endsWith(tag)), "merged subject, the campaign's own copy of the design");
      assert.match(mail[0]!.html!, /\/unsubscribe\/[A-Za-z0-9_-]{20,}/);
      assert.match(mail[0]!.headers!["List-Unsubscribe"]!, /^<https?:\/\/[^>]+\/api\/marketing\/unsubscribe\?token=/);
      assert.equal(mail[0]!.headers!["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");

      // One of the two still waiting unsubscribes before their turn.
      const waiting = await db.marketingSend.findFirstOrThrow({ where: { campaignId: id, status: "QUEUED" }, include: { contact: true } });
      assert.deepEqual(await unsubscribe(waiting.contact.unsubscribeToken, "page"), { unsubscribed: true });
      await runCampaignJob(id);
      const c = await db.marketingCampaign.findUniqueOrThrow({ where: { id } });
      assert.equal(c.status, "SENT");
      assert.equal(c.sent, 3);
      assert.equal(c.skipped, 1);
      assert.ok(c.finishedAt);
      assert.ok((await db.marketingContact.findUniqueOrThrow({ where: { email: `info@ace-${tag}.co.ke` } })).lastEmailedAt);
    } finally {
      await saveMarketingSettings(p, DEFAULT_SETTINGS);
    }
  });

  it("stops a campaign: what was not sent is skipped", async () => {
    const p = await admin();
    const tag = uid();
    await importContacts(p, await leadsWorkbook(tag), { dryRun: false });
    const ids = (await db.marketingContact.findMany({ where: { company: { endsWith: tag }, email: { not: null } }, select: { id: true } })).map((c) => c.id);
    const { id } = await createCampaign(p, { content, audience: { type: "contacts", contactIds: ids } });
    await cancelCampaign(p, id);
    const r = await processCampaign(id);
    assert.equal(r.sent, 0);
    const c = await db.marketingCampaign.findUniqueOrThrow({ where: { id } });
    assert.equal(c.status, "CANCELLED");
    assert.equal(c.skipped, 4);
  });

  it("sends one email to a new address (adding it as a contact) and refuses one who unsubscribed", async () => {
    const p = await admin();
    const email = `owner-${uid()}@newbiz.co.ke`;
    const { id, total } = await createCampaign(p, { content, single: { email, company: "New Biz" } });
    assert.equal(total, 1);
    const contact = await db.marketingContact.findUniqueOrThrow({ where: { email } });
    assert.equal(contact.source, "Single email");
    const before = outbox.length;
    await processCampaign(id);
    assert.equal(outbox.length, before + 1);
    assert.equal(outbox.at(-1)!.subject, "Hello New Biz");
    assert.equal((await db.marketingCampaign.findUniqueOrThrow({ where: { id } })).kind, "SINGLE");

    await unsubscribe(contact.unsubscribeToken, "one-click");
    const err = await rejection(() => createCampaign(p, { content, single: { contactId: contact.id } }));
    assert.equal((err as ApiError).code, "SUPPRESSED");
    assert.equal((await contactForToken(contact.unsubscribeToken))?.unsubscribed, true);
    assert.equal(await contactForToken("not-a-real-token-at-all"), null);
  });

  it("will not give one address to two contacts", async () => {
    const p = await admin();
    const email = `dup-${uid()}@x.co.ke`;
    await createContact(p, { company: "First", email, phone: null, category: null, segment: null, address: null, website: null, notes: null });
    const err = await rejection(() => createContact(p, { company: "Second", email, phone: null, category: null, segment: null, address: null, website: null, notes: null }));
    assert.equal((err as ApiError).code, "EMAIL_TAKEN");
  });

  it("stores email pictures resized and serves only uploaded ones", async () => {
    const p = await admin();
    const sharp = (await import("sharp")).default;
    const big = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#f5a623" } }).jpeg().toBuffer();
    const img = await uploadImage(p, new File([new Uint8Array(big)], "banner.jpg", { type: "image/jpeg" }));
    assert.equal(img.width, 1200, "resized for email");
    assert.match(img.url, /^\/email-images\/[a-f0-9]{24}$/);
    const served = await readImage(img.id);
    assert.equal(served?.mimeType, "image/jpeg");
    assert.equal(await readImage("../../etc/passwd"), null);
    const notImage = await rejection(() => uploadImage(p, new File([new TextEncoder().encode("<svg onload=alert(1)>")], "x.png")));
    assert.equal((notImage as ApiError).status, 400);
  });
});
