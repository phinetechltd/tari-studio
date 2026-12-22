import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readBalance, readPacks, signRequest } from "./byteplus-billing";

const base = {
  accessKeyId: "AKAPtest",
  secretAccessKey: "c2VjcmV0",
  method: "GET" as const,
  query: { Version: "2022-01-01", Action: "QueryBalanceAcct" },
  body: "",
  now: new Date("2026-12-22T14:30:05.123Z"),
};

describe("BytePlus billing API", () => {
  it("signs a request the way BytePlus's OpenAPI expects (HMAC-SHA256, scope date/region/billing/request)", () => {
    const h = signRequest(base);
    assert.equal(h["X-Date"], "20261222T143005Z");
    assert.equal(h["X-Content-Sha256"], "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "the hash of an empty body");
    assert.match(h.Authorization!, /^HMAC-SHA256 Credential=AKAPtest\/20261222\/ap-southeast-1\/billing\/request, SignedHeaders=host;x-content-sha256;x-date, Signature=[0-9a-f]{64}$/);
    assert.equal(h.Host, "open.byteplusapi.com");
  });

  it("gives the same signature for the same request, and a different one when anything changes", () => {
    const sig = (o: Partial<typeof base>) => signRequest({ ...base, ...o }).Authorization!.split("Signature=")[1];
    assert.equal(sig({}), sig({ query: { Action: "QueryBalanceAcct", Version: "2022-01-01" } }), "query order does not matter");
    assert.notEqual(sig({}), sig({ body: "{}" }));
    assert.notEqual(sig({}), sig({ secretAccessKey: "other" }));
    assert.notEqual(sig({}), sig({ now: new Date("2026-12-23T14:30:05Z") }));
  });

  it("reads the balance and token packs as numbers", () => {
    assert.deepEqual(readBalance({ AvailableBalance: "87.40", CashBalance: "100.00", FreezeAmount: "2.60", ArrearsBalance: "0", CreditLimit: "0", Currency: "USD" }), {
      currency: "USD",
      availableUsd: 87.4,
      cashUsd: 100,
      frozenUsd: 2.6,
      arrearsUsd: 0,
      creditLimitUsd: 0,
    });
    const [pack] = readPacks([{ InstanceNo: "Instance1", ConfigurationName: "Seedance tokens 10M", ProductName: "ModelArk", TotalAmount: "10000000", AvailableAmount: "7500000", Unit: "tokens", Status: "Effective", ExpiryTime: "2027-12-22T00:00:00Z" }]);
    assert.deepEqual(pack, { id: "Instance1", name: "Seedance tokens 10M", product: "ModelArk", total: 10_000_000, available: 7_500_000, unit: "tokens", status: "Effective", expiresAt: "2027-12-22T00:00:00Z" });
    assert.deepEqual(readPacks(null), []);
  });
});
