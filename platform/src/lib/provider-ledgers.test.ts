import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bytePlusCost, DEFAULT_BYTEPLUS_PRICES, estimateVideoTokens, formatLedger, isLedgerKey, ledgerFor, LEDGERS, readBytePlusUsage, usdMicrosToLedgerMilli } from "./provider-ledgers";

describe("a balance for each generation platform", () => {
  it("counts Higgsfield in credits that lapse, and BytePlus in dollars that do not", () => {
    assert.equal(LEDGERS.HIGGSFIELD.unit, "credits");
    assert.equal(LEDGERS.HIGGSFIELD.expires, true);
    assert.equal(LEDGERS.BYTEPLUS.unit, "usd");
    assert.equal(LEDGERS.BYTEPLUS.expires, false);
    assert.equal(formatLedger(1250.55, "HIGGSFIELD"), "1,250.6 credits");
    assert.equal(formatLedger(12.4, "BYTEPLUS"), "US$12.40");
    assert.equal(formatLedger(-0.5, "BYTEPLUS"), "-US$0.50");
  });

  it("books each platform's renders to its own ledger; the simulator stays on Higgsfield's", () => {
    assert.equal(ledgerFor("byteplus"), "BYTEPLUS");
    assert.equal(ledgerFor("higgsfield"), "HIGGSFIELD");
    assert.equal(ledgerFor("simulator"), "HIGGSFIELD");
    assert.equal(ledgerFor(null), "HIGGSFIELD");
    assert.ok(isLedgerKey("BYTEPLUS") && !isLedgerKey("byteplus") && !isLedgerKey("OPENAI"));
  });
});

describe("what a BytePlus render cost", () => {
  const prices = { imageUsd: 0.035, videoUsdPerMTok: 2 };

  it("reads ModelArk's usage block from a picture reply and a finished task", () => {
    assert.deepEqual(readBytePlusUsage({ usage: { generated_images: 1, output_tokens: 16384, total_tokens: 16384 } }), { completionTokens: 16384, generatedImages: 1 });
    assert.deepEqual(readBytePlusUsage({ status: "succeeded", usage: { completion_tokens: 246840, total_tokens: 246840 } }), { completionTokens: 246840, generatedImages: null });
    assert.deepEqual(readBytePlusUsage({ status: "succeeded" }), { completionTokens: null, generatedImages: null });
    assert.deepEqual(readBytePlusUsage(null), { completionTokens: null, generatedImages: null });
  });

  it("prices a picture per picture, and a video by its reported tokens", () => {
    assert.deepEqual(bytePlusCost("IMAGE", {}, prices), { usdMicros: 35_000, tokens: null, estimated: false });
    assert.equal(bytePlusCost("IMAGE", { generatedImages: 2 }, prices).usdMicros, 70_000);
    assert.deepEqual(bytePlusCost("VIDEO", { completionTokens: 246_840 }, prices), { usdMicros: 493_680, tokens: 246_840, estimated: false });
  });

  it("estimates a video's tokens from its size and length when the task reported none", () => {
    assert.equal(estimateVideoTokens("720p", 5), 108_000);
    assert.equal(estimateVideoTokens("1080p", 10), 486_000);
    assert.equal(estimateVideoTokens(null, null), 108_000, "720p and 5 s when unknown");
    const c = bytePlusCost("VIDEO", { completionTokens: null }, prices, { resolution: "720p", seconds: 5 });
    assert.equal(c.estimated, true);
    assert.equal(c.usdMicros, 216_000);
  });

  it("keeps the ledger in thousandths of a dollar, and starts from list-like rates", () => {
    assert.equal(usdMicrosToLedgerMilli(493_680), 494);
    assert.ok(DEFAULT_BYTEPLUS_PRICES.imageUsd > 0 && DEFAULT_BYTEPLUS_PRICES.videoUsdPerMTok > 0);
  });
});
