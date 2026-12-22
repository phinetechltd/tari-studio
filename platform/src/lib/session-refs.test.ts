import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pickSessionRefs, refsWanted } from "./session-refs";

describe("words that point back to the project's earlier media", () => {
  it("hears the ways people point back, and which kind they mean", () => {
    assert.deepEqual(refsWanted("the same woman, now at the beach")?.kinds, ["IMAGE"]);
    assert.deepEqual(refsWanted("Put that character in a matatu")?.kinds, ["IMAGE"]);
    assert.deepEqual(refsWanted("make the last video longer")?.kinds, ["VIDEO"]);
    assert.deepEqual(refsWanted("continue it with a happy ending")?.kinds, ["VIDEO"]);
    assert.deepEqual(refsWanted("use the picture from before")?.kinds, ["IMAGE"]);
    assert.deepEqual(refsWanted("same song, new dancers")?.kinds, ["AUDIO"]);
    assert.deepEqual(refsWanted("like the last one but at night")?.kinds, ["IMAGE"], "no kind named: pictures");
    assert.equal(refsWanted("the same woman")?.phrase, "the same woman");
  });

  it("leaves ordinary requests alone", () => {
    for (const w of ["a woman selling chai at dawn", "a 15 second video of a matatu", "the best tea in Nairobi", "same day delivery poster"]) {
      assert.equal(refsWanted(w), null, w);
    }
  });

  it("picks the most recent of each wanted kind, within the limits and 30 seconds of clips", () => {
    const c = [
      { ref: "asset:old", kind: "IMAGE", createdAt: "2026-12-01T10:00:00Z" },
      { ref: "attachment:mid", kind: "IMAGE", createdAt: "2026-12-02T10:00:00Z" },
      { ref: "asset:new", kind: "IMAGE", createdAt: "2026-12-03T10:00:00Z" },
      { ref: "asset:clip1", kind: "VIDEO", createdAt: "2026-12-03T11:00:00Z", durationSeconds: 25 },
      { ref: "asset:clip2", kind: "VIDEO", createdAt: "2026-12-03T09:00:00Z", durationSeconds: 10 },
    ];
    assert.deepEqual(pickSessionRefs(c, refsWanted("the same woman")!).map((x) => x.ref), ["asset:new", "attachment:mid"]);
    assert.deepEqual(pickSessionRefs(c, refsWanted("continue the video")!).map((x) => x.ref), ["asset:clip1"]);
    assert.deepEqual(pickSessionRefs(c, refsWanted("continue the video")!, { VIDEO: 2 }).map((x) => x.ref), ["asset:clip1"], "two clips would pass 30 seconds");
    assert.deepEqual(pickSessionRefs([], refsWanted("the same woman")!), []);
  });
});
