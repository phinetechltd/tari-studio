import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cellText, mapHeaders, parseContactSheets, splitEmails } from "./marketing-import";

describe("reading contacts from spreadsheets", () => {
  it("splits cells with several addresses and drops what is not an address", () => {
    assert.deepEqual(splitEmails("admin@prsk.co.ke; prsk@prsk.co.ke, MEMBERSHIP@prsk.co.ke"), ["admin@prsk.co.ke", "prsk@prsk.co.ke", "membership@prsk.co.ke"]);
    assert.deepEqual(splitEmails("Email: <info@x.co.ke>."), ["info@x.co.ke"]);
    assert.deepEqual(splitEmails("call us"), []);
    assert.deepEqual(splitEmails({ text: "sales@y.com", hyperlink: "mailto:sales@y.com" }), ["sales@y.com"]);
  });

  it("reads rich text and formula cells as text", () => {
    assert.equal(cellText({ richText: [{ text: "Acme " }, { text: "Ltd" }] }), "Acme Ltd");
    assert.equal(cellText({ formula: "A1", result: 42 }), "42");
  });

  it("matches headers loosely and needs a company column", () => {
    assert.deepEqual(mapHeaders(["#", "Company", "Category", "Segment", "Email", "Phone", "Address", "Website / source", "Notes"]), { company: 1, email: 4, phone: 5, category: 2, segment: 3, address: 6, website: 7, notes: 8 });
    assert.equal(mapHeaders(["Body", "Role", "Email"])?.segment, 1);
    assert.equal(mapHeaders(["Item", "Detail"]), null);
  });

  it("reads every sheet with companies, keeps rows without email, merges duplicates and tags rows by sheet", () => {
    const parsed = parseContactSheets([
      {
        name: "Master",
        rows: [
          ["#", "Company", "Category", "Segment", "Email", "Phone"],
          [1, "Ace Autos", "Automotive", "Car dealer", "INFO@ace.co.ke", "0700 000 000"],
          [2, "Ace Autos Ltd", "Automotive", null, "info@ace.co.ke; sales@ace.co.ke", null],
          [3, "", "Automotive", null, "nobody@x.co.ke", null],
          [4, "Bad Email Co", null, null, "not an email", null],
        ],
      },
      { name: "Leads to enrich", rows: [["Company", "Segment", "Found via", "Email", "Phone", "Website", "Status"], ["Tabala Digital", "Digital marketing", "truehost.co.ke", null, null, null, "Contact details not yet verified"]] },
      { name: "Notes", rows: [["Item", "Detail"], ["Purpose", "x"]] },
    ]);
    assert.equal(parsed.contacts.length, 3);
    const ace = parsed.contacts.find((c) => c.email === "info@ace.co.ke")!;
    assert.equal(ace.company, "Ace Autos", "the first row wins");
    assert.deepEqual(ace.otherEmails, ["sales@ace.co.ke"], "the duplicate's extra address is kept");
    assert.deepEqual(ace.tags, [], "a generic sheet name is not a tag");
    const tabala = parsed.contacts.find((c) => c.company === "Tabala Digital")!;
    assert.equal(tabala.email, null);
    assert.equal(tabala.website, "truehost.co.ke");
    assert.equal(tabala.notes, "Contact details not yet verified");
    assert.deepEqual(tabala.tags, ["Leads to enrich"]);
    assert.equal(parsed.duplicates, 1);
    assert.deepEqual(parsed.skippedSheets, ["Notes"]);
    assert.ok(parsed.problems.some((p) => p.reason === "No company name"));
    assert.ok(parsed.problems.some((p) => /not an email address/.test(p.reason)));
  });

  it("brings back an exported list's other emails, tags and unsubscribed status", () => {
    const parsed = parseContactSheets([
      {
        name: "Contacts",
        rows: [
          ["Company", "Email", "Other emails", "Phone", "Category", "Segment", "Address", "Website", "Notes", "Tags", "Status", "Last emailed"],
          ["Zed Ltd", "hi@zed.co.ke", "a@zed.co.ke; b@zed.co.ke", null, null, null, null, null, null, "Nairobi; Q4", "Unsubscribed", "2026-10-01"],
        ],
      },
    ]);
    const z = parsed.contacts[0]!;
    assert.deepEqual(z.otherEmails, ["a@zed.co.ke", "b@zed.co.ke"]);
    assert.deepEqual(z.tags, ["Nairobi", "Q4"]);
    assert.equal(z.suppressed, "UNSUBSCRIBED");
    assert.equal(z.notes, null, "Notes is its own column; Status is not notes here");
  });
});
