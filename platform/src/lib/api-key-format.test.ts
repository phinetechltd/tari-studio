import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { API_KEY_HINT_LENGTH, API_KEY_LENGTH, bearerApiKey, hashApiKey, isReadPermission, looksLikeApiKey, mintApiKey } from "./api-key-format";

describe("api keys", () => {
  it("mints a recognisable key, its hash and a short hint", () => {
    const k = mintApiKey();
    assert.equal(k.token.length, API_KEY_LENGTH);
    assert.ok(k.token.startsWith("tsk_"));
    assert.equal(k.hash, hashApiKey(k.token));
    assert.equal(k.hint, k.token.slice(0, API_KEY_HINT_LENGTH));
    assert.notEqual(mintApiKey().token, k.token);
  });

  it("recognises only well-formed keys", () => {
    assert.ok(looksLikeApiKey(mintApiKey().token));
    assert.equal(looksLikeApiKey("tsk_short"), false);
    assert.equal(looksLikeApiKey("x".repeat(API_KEY_LENGTH)), false);
    assert.equal(looksLikeApiKey(mintApiKey().token.replace(/.$/, "$")), false);
  });

  it("reads the bearer header case-insensitively and ignores session tokens", () => {
    const k = mintApiKey().token;
    assert.equal(bearerApiKey(new Headers({ authorization: `bearer ${k}` })), k);
    assert.equal(bearerApiKey(new Headers({ Authorization: `Bearer ${k}` })), k);
    assert.equal(bearerApiKey(new Headers({ authorization: "Bearer eyJhbGciOi.jwt.token" })), null);
    assert.equal(bearerApiKey(new Headers()), null);
  });

  it("classifies read permissions for the read-only scope", () => {
    assert.ok(isReadPermission("brand:read"));
    assert.ok(isReadPermission("ai:usage"));
    assert.equal(isReadPermission("brand:write"), false);
    assert.equal(isReadPermission("post:schedule"), false);
    assert.equal(isReadPermission("assistant:use"), false);
  });
});
