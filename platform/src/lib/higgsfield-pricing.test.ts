import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ratesFromDescription, usdFromDescription } from "./higgsfield-pricing";

// Higgsfield's answer for alibaba/wan-3.0/text-to-video (AK1, AK2), from the production log on 22 Dec 2026.
const WAN =
  "Standard self-serve rates in USD per video second: 480p: $0.0375; 720p: $0.0750; 1080p: $0.1500. Total price = selected rate × output duration in seconds.";

describe("Higgsfield price lists in words", () => {
  it("reads the rate for each resolution", () => {
    assert.deepEqual(ratesFromDescription(WAN), { "480p": 0.0375, "720p": 0.075, "1080p": 0.15 });
  });

  it("prices a video by its resolution and length", () => {
    assert.equal(usdFromDescription(WAN, { resolution: "720p", duration: 10 }), 0.75);
    assert.equal(usdFromDescription(WAN, { resolution: "1080p", duration: 5 }), 0.75);
    assert.equal(usdFromDescription(WAN, { resolution: "480P", duration: 4 }), 0.15);
  });

  it("takes the next resolution up when the asked one is not listed, never under-charging", () => {
    assert.equal(usdFromDescription(WAN, { resolution: "768p", duration: 10 }), 1.5);
    assert.equal(usdFromDescription(WAN, { resolution: "4k", duration: 2 }), 0.15, "an unknown size prices at 720p or above");
    assert.equal(usdFromDescription(WAN, { duration: 2 }), 0.15, "no resolution: 720p");
  });

  it("needs a length for a per-second price, and reads a flat price without one", () => {
    assert.equal(usdFromDescription(WAN, { resolution: "720p" }), null);
    assert.equal(usdFromDescription("Flat price: $0.03 per image.", {}), 0.03);
    assert.equal(usdFromDescription("Contact sales for pricing.", { duration: 5 }), null);
  });
});
