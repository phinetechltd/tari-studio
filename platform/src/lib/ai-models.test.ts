import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ALLOWANCE_EXEMPT_FEATURES, costMicros, hasPrice } from "./ai-models";

describe("AI model prices", () => {
  const usage = { inputTokens: 1_000_000, outputTokens: 1_000_000 };

  it("prices unlisted models only when an admin set a price, and lets it override the list", () => {
    const nvidia = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning";
    assert.equal(costMicros(nvidia, usage), 0, "unpriced: no guess");
    assert.equal(hasPrice(nvidia), false);
    const overrides = { [nvidia]: { inputPerMTok: 100_000, outputPerMTok: 400_000 } };
    assert.equal(costMicros(nvidia, usage, overrides), 500_000);
    assert.equal(hasPrice(nvidia, overrides), true);
    assert.equal(costMicros("claude-haiku-4-5", usage), 6_000_000);
    assert.equal(costMicros("claude-haiku-4-5", usage, { "claude-haiku-4-5": { inputPerMTok: 0, outputPerMTok: 0 } }), 0, "an admin price wins");
  });

  it("keeps the platform's own work out of the plan's AI allowance", () => {
    assert.deepEqual([...ALLOWANCE_EXEMPT_FEATURES].sort(), ["assistant_summary", "blog_post", "brand_memory", "prompt_director"]);
  });
});
