import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fillMergeFields, renderMarketingEmail, SNIPPETS, unknownMergeFields, type EmailBrand } from "./marketing-email";

const brand: EmailBrand = { productName: "Tari Studio", siteUrl: "https://taristudio.africa", footer: "Sent by Tari Studio to {{company}}.", operatorName: "PhineTech Ltd" };

const render = (body: string, extra: Partial<Parameters<typeof renderMarketingEmail>[0]> = {}) =>
  renderMarketingEmail({ subject: "Hello {{company|there}}", preheader: "Ads in minutes", heroImage: null, body, values: { company: "Acacia Motors", plans_from: "KES 2,350 a month" }, brand, unsubscribeUrl: "https://taristudio.africa/unsubscribe/tok123", ...extra });

describe("marketing email merge fields", () => {
  it("fills known fields, uses fallbacks, and empties unknown ones", () => {
    assert.equal(fillMergeFields("Hi {{company}}, {{segment|friend}}! {{ nope }}", { company: "Acacia" }), "Hi Acacia, friend! ");
    assert.equal(fillMergeFields("{{company|there}}", { company: "  " }), "there");
    assert.deepEqual(unknownMergeFields("{{company}} {{first_name}} {{first_name}}"), ["first_name"]);
  });
});

describe("marketing email rendering", () => {
  it("puts the merged subject, the hidden preview line and the company design in place", () => {
    const e = render("## Hello {{company}}\n\nWelcome.");
    assert.equal(e.subject, "Hello Acacia Motors");
    assert.match(e.html, /<title>Hello Acacia Motors<\/title>/);
    assert.match(e.html, /display:none[^>]*>Ads in minutes/);
    assert.match(e.html, /tari-afro-horizontal\.png/, "logo header");
    assert.match(e.html, /name="viewport"/);
    assert.match(e.html, /@media \(max-width: 620px\)/, "phone layout");
    assert.match(e.html, />Hello Acacia Motors<\/h2>/);
  });

  it("always ends with the footer, the sender and the reader's own unsubscribe link", () => {
    const e = render("Body");
    assert.match(e.html, /Sent by Tari Studio to Acacia Motors\./);
    assert.match(e.html, /managed by PhineTech Ltd/);
    assert.match(e.html, /href="https:\/\/taristudio\.africa\/unsubscribe\/tok123"[^>]*>Unsubscribe/);
    assert.match(e.text, /Unsubscribe: https:\/\/taristudio\.africa\/unsubscribe\/tok123/);
  });

  it("turns a lone button link into a button and a lone picture into a full-width picture, with site paths made absolute", () => {
    const e = render(`${SNIPPETS.button("Start free", "/signup")}\n\n${SNIPPETS.image("/showcase/tari-poster.jpg", "A poster")}`);
    assert.match(e.html, /<a href="https:\/\/taristudio\.africa\/signup"[^>]*>Start free<\/a><\/td>/);
    assert.match(e.html, /<img src="https:\/\/taristudio\.africa\/showcase\/tari-poster\.jpg" alt="A poster" width="544" style="display:block;width:100%/);
    assert.match(e.text, /Start free: https:\/\/taristudio\.africa\/signup/);
  });

  it("shows the hero picture across the top when there is one", () => {
    const e = render("Body", { heroImage: "/showcase/tari-ad-24s.jpg" });
    assert.match(e.html, /<img src="https:\/\/taristudio\.africa\/showcase\/tari-ad-24s\.jpg" alt="" width="600"/);
  });

  it("never lets text or merge values inject markup or unsafe links", () => {
    const e = render('<script>alert(1)</script> [click](javascript:alert(1)) ![x](data:image/png;base64,AAA)', { values: { company: '"><img src=x onerror=alert(1)>' } });
    assert.doesNotMatch(e.html, /<script>/);
    assert.doesNotMatch(e.html, /href="javascript:/, "an unsafe link stays plain text");
    assert.doesNotMatch(e.html, /src="data:/);
    assert.doesNotMatch(e.html, /<img src=x/);
    assert.match(e.html, /&lt;script&gt;/);
  });

  it("renders lists, notes and dividers in the plain-text version too", () => {
    const e = render("- one\n- two\n\n> A note\n\n---\n\nVisit [our site](https://example.com)");
    assert.match(e.html, /<ul[^>]*><li[^>]*>one<\/li><li[^>]*>two<\/li><\/ul>/);
    assert.match(e.text, /- one\n- two/);
    assert.match(e.text, /A note/);
    assert.match(e.text, /our site \(https:\/\/example\.com\)/);
  });
});
