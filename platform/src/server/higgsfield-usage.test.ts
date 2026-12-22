import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sumUsage } from "./higgsfield-usage";

describe("Higgsfield's usage report", () => {
  it("adds up every bucket and page by model, most expensive first", () => {
    const usage = sumUsage([
      {
        time_series: [
          { results: [{ model: "higgsfield-ai/soul/v2/standard", quantity: "120", cost: "11.2800" }] },
          { results: [{ model: "bytedance/seedance-2.5/text-to-video", quantity: "3", cost: "2.10" }, { model: "higgsfield-ai/soul/v2/standard", quantity: 2, cost: 0.188 }] },
        ],
      },
      { time_series: [{ results: [{ model: "bytedance/seedance-2.5/text-to-video", quantity: "1", cost: "0.70" }] }] },
      null,
    ]);
    assert.equal(usage.generations, 126);
    assert.equal(usage.usd, 14.268);
    assert.deepEqual(usage.byModel.map((m) => [m.model, m.generations, m.usd]), [
      ["higgsfield-ai/soul/v2/standard", 122, 11.468],
      ["bytedance/seedance-2.5/text-to-video", 4, 2.8],
    ]);
  });

  it("reads an empty or malformed report as nothing used", () => {
    assert.deepEqual(sumUsage([{}, { time_series: [{ results: [{ quantity: "x", cost: "y" }] }] }]), { usd: 0, generations: 0, byModel: [{ model: "unknown", generations: 0, usd: 0 }] });
  });
});
