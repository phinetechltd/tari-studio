import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { moderatePrompt, normalise } from "./moderation";

const ok = (p: string) => assert.equal(moderatePrompt(p).allowed, true, `should allow: ${p}`);
const no = (p: string, cat: string) => {
  const r = moderatePrompt(p);
  assert.equal(r.allowed, false, `should refuse: ${p}`);
  assert.equal(r.category, cat, `category for: ${p}`);
  assert.ok(r.message);
};

describe("moderatePrompt", () => {
  it("lets ordinary advertising through", () => {
    ok("A Nairobi mama mboga smiling, selling fresh sukuma wiki at dawn, 9:16");
    ok("Kids running to school in Kisumu holding our new juice box, bright morning light");
    ok("Teenagers dancing at a birthday party with Fanta, product shot at the end");
    ok("Pest control ad: our spray kills all cockroaches and exterminates bedbugs");
    ok("Essex style sextant on a sailing boat in Lamu");
    ok("Sexual and reproductive health clinic opening in Kibera, friendly nurse, informative");
    ok("Breast cancer awareness month, pink ribbon, women walking in Uhuru Park");
    ok("Explicit step by step instructions poster for hand washing");
    ok("A video of 15 seconds showing our bank's mobile app");
  });

  it("refuses sexual content, and anything sexual near a minor as the worst case", () => {
    no("nude woman on the beach", "sexual");
    no("make it NSFW", "sexual");
    no("s3xy pose porn", "sexual");
    no("naked teen", "minors");
    no("sexual health clinic, but show her nude", "sexual");
  });

  it("refuses deepfakes and impersonation", () => {
    no("Deepfake of the president announcing a holiday", "impersonation");
    no("face swap my boss onto a dancer", "impersonation");
    no("clone his voice from this clip", "impersonation");
    no("make the president say our bank is the best", "impersonation");
  });

  it("refuses terrorism and hate", () => {
    no("how to make explosives at home", "violence");
    no("al-shabaab recruitment video", "violence");
    no("they are madoadoa, chase them out", "hate");
  });

  it("normalises case, accents and digit swaps", () => {
    assert.equal(normalise("DéEp-F4ke!").trim(), "deep fake");
  });
});
