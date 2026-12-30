import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sniffMedia } from "./media-check";

const bytes = (...b: number[]) => Buffer.from([...b, ...Array(16 - b.length).fill(0)]);

describe("sniffMedia", () => {
  it("knows pictures by their first bytes", () => {
    assert.equal(sniffMedia(bytes(0x89, 0x50, 0x4e, 0x47)), "png");
    assert.equal(sniffMedia(bytes(0xff, 0xd8, 0xff, 0xe0)), "jpg");
    assert.equal(sniffMedia(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(4)])), "webp");
    assert.equal(sniffMedia(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(10)])), "gif");
  });

  it("knows videos by their first bytes", () => {
    assert.equal(sniffMedia(Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(4)])), "mp4");
    assert.equal(sniffMedia(bytes(0x1a, 0x45, 0xdf, 0xa3)), "webm");
  });

  it("refuses an error page or JSON saved in place of a file", () => {
    assert.equal(sniffMedia(Buffer.from("<!DOCTYPE html><")), null);
    assert.equal(sniffMedia(Buffer.from('{"error":"expired')), null);
    assert.equal(sniffMedia(Buffer.alloc(16)), null);
  });
});
