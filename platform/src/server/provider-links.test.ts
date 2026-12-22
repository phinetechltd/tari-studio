import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.AUTH_SECRET ??= "a-test-secret-that-is-long-enough-0123";
process.env.DATABASE_URL ??= "postgresql://x@localhost/x";

import { hasPublicBaseUrl, verifyProviderLink } from "./provider-links";

describe("signed links for the generation service", () => {
  it("rejects names outside the provider folder, missing or forged signatures, and expired links", () => {
    const name = `${"a".repeat(64)}.mp4`;
    assert.equal(verifyProviderLink("../.env", String(Date.now() + 1000), "x"), null);
    assert.equal(verifyProviderLink(name, null, "x"), null);
    assert.equal(verifyProviderLink(name, String(Date.now() + 1000), "forged"), null);
    assert.equal(verifyProviderLink(name, String(Date.now() - 1), "x"), null);
  });

  it("knows a public address from a local one", () => {
    assert.equal(hasPublicBaseUrl("https://tari.africa"), true);
    assert.equal(hasPublicBaseUrl("http://localhost:3400"), false);
    assert.equal(hasPublicBaseUrl("http://192.168.1.4:3400"), false);
  });
});

describe("a link this server signed", () => {
  it("is accepted until it expires, and only for its own file", async () => {
    const { providerLink } = await import("./provider-links");
    const now = Date.now();
    const url = new URL(await providerLink(new TextEncoder().encode("clip-bytes"), "video/mp4", now));
    const name = url.pathname.split("/").pop()!;
    const e = url.searchParams.get("e");
    const s = url.searchParams.get("s");
    assert.equal(verifyProviderLink(name, e, s, now), `provider-files/${name}`);
    assert.equal(verifyProviderLink(`${"b".repeat(64)}.mp4`, e, s, now), null, "another file");
    assert.equal(verifyProviderLink(name, e, s, now + 7 * 3_600_000), null, "after it expires");
  });
});
