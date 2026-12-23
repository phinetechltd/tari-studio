import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { referenceNames } from "./prompt-recipes";

describe("reference names for the director", () => {
  it("names people's pictures first and style pictures last, as style only", () => {
    assert.equal(referenceNames({ images: 2, videos: 0, audios: 0 }), "@Image1, @Image2: the reference picture(s)");
    const mixed = referenceNames({ images: 3, videos: 0, audios: 0, styles: 1 });
    assert.match(mixed, /^@Image1, @Image2: the reference picture\(s\); @Image3: style reference\(s\) only: copy their drawing or photographic style, colour and light exactly, never their people/);
    assert.match(referenceNames({ images: 2, videos: 0, audios: 0, styles: 2 }), /^@Image1, @Image2: style reference\(s\) only/);
  });
});
