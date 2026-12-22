import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { attachmentKind, countAttachments, filesForMode, mp4DurationSeconds, routeMode, wavDurationSeconds } from "./studio-routing";

/** A minimal MP4: an ftyp box, then moov > mvhd (version 0) with a timescale and duration. */
function mp4(timescale: number, duration: number): Uint8Array {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, out.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    return out;
  };
  const mvhd = new Uint8Array(100);
  const v = new DataView(mvhd.buffer);
  v.setUint32(12, timescale);
  v.setUint32(16, duration);
  const ftyp = box("ftyp", new Uint8Array(8));
  const moov = box("moov", box("mvhd", mvhd));
  const all = new Uint8Array(ftyp.length + moov.length);
  all.set(ftyp);
  all.set(moov, ftyp.length);
  return all;
}

/** A minimal PCM WAV header with a data chunk of `bytes` at `byteRate`. */
function wav(byteRate: number, bytes: number): Uint8Array {
  const out = new Uint8Array(44 + bytes);
  const v = new DataView(out.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint32(28, byteRate, true);
  put(36, "data");
  v.setUint32(40, bytes, true);
  return out;
}

describe("Studio attachments", () => {
  it("knows which files it takes", () => {
    assert.equal(attachmentKind("image/webp"), "IMAGE");
    assert.equal(attachmentKind("video/mp4"), "VIDEO");
    assert.equal(attachmentKind("audio/wav"), "AUDIO");
    // Phone formats are taken and converted to MP4 / WAV on upload (src/server/media-convert.ts).
    assert.equal(attachmentKind("video/quicktime"), "VIDEO");
    assert.equal(attachmentKind("audio/mpeg"), "AUDIO");
    assert.equal(attachmentKind("application/zip"), null);
  });

  it("sends each set of files to the right kind of generation", () => {
    const c = (images: number, videos = 0, audios = 0) => ({ images, videos, audios });
    assert.deepEqual(routeMode("video", c(0)), { mode: "video", reason: null }, "words only");
    assert.equal(routeMode("video", c(1)).mode, "reference", "one picture guides the video; it is not the first frame");
    assert.equal(routeMode("video", c(1), "Wanjiru and her two friends dance at a wedding").mode, "reference", "a described scene uses the picture's person");
    assert.equal(routeMode("video", c(1), "animate this photo, the waves move").mode, "animate", "asked to animate: the picture opens the video");
    assert.equal(routeMode("video", c(1), "bring this picture to life").mode, "animate");
    assert.equal(routeMode("video", c(1), "use it as the first frame").mode, "animate");
    assert.equal(routeMode("video", c(2)).mode, "reference", "several pictures guide it");
    assert.equal(routeMode("video", c(0, 0, 1)).mode, "reference", "audio guides it");
    assert.equal(routeMode("video", c(1, 1)).mode, "edit", "a clip is changed (video to video)");
    assert.match(routeMode("video", c(1, 1)).reason!, /guided by 1 more file/);
    assert.equal(routeMode("image", c(2)).mode, "image-edit");
    assert.match(routeMode("image", c(2)).reason!, /2 pictures/);
    assert.equal(routeMode("image", c(0, 1)).mode, "image", "a clip cannot make a picture");
    assert.equal(routeMode("extend", c(3)).mode, "extend", "continuing a finished clip keeps its source");
    assert.deepEqual(countAttachments([{ kind: "IMAGE" }, { kind: "VIDEO" }, { kind: "IMAGE" }]), { images: 2, videos: 1, audios: 0 });
  });

  it("reads a clip's length from the file", () => {
    assert.equal(mp4DurationSeconds(mp4(1000, 12_500)), 12.5);
    assert.equal(mp4DurationSeconds(mp4(90_000, 2_700_000)), 30);
    assert.equal(mp4DurationSeconds(new Uint8Array(20)), null);
    assert.equal(wavDurationSeconds(wav(16_000, 32_000)), 2);
    assert.equal(wavDurationSeconds(new Uint8Array(10)), null);
  });

  it("sends only the files a mode and model use", () => {
    const f = (kind: "IMAGE" | "VIDEO" | "AUDIO", n: number) => ({ kind, n });
    const list = [f("IMAGE", 1), f("VIDEO", 2), f("IMAGE", 3), f("AUDIO", 4), f("IMAGE", 5), f("IMAGE", 6), f("IMAGE", 7)];
    assert.deepEqual(filesForMode("image-edit", list).map((x) => x.n), [1, 3, 5, 6, 7], "a picture is made from pictures only");
    assert.deepEqual(filesForMode("image-edit", list, { images: 3, videos: 0, audios: 0 }).map((x) => x.n), [1, 3, 5], "the first pictures the model takes");
    assert.deepEqual(filesForMode("animate", list).map((x) => x.n), [1], "the first picture is the first frame");
    assert.deepEqual(filesForMode("edit", list, { images: 2, videos: 0, audios: 1 }).map((x) => x.n), [1, 2, 3, 4], "the edited clip is not a reference");
    assert.deepEqual(filesForMode("video", list), [], "words only");
    assert.deepEqual(filesForMode("extend", list), [], "an extension keeps its clip");
  });

  it("treats a PDF as a brief: it never changes the kind of generation and always goes with the request", () => {
    const list = [{ n: 1, kind: "DOCUMENT" as const }, { n: 2, kind: "IMAGE" as const }];
    assert.equal(routeMode("video", countAttachments(list)).mode, "reference");
    assert.equal(routeMode("video", countAttachments([list[0]!])).mode, "video", "a PDF alone: words (the brief) only");
    assert.deepEqual(filesForMode("video", [list[0]!]).map((x) => x.n), [1]);
    assert.deepEqual(filesForMode("reference", list, { images: 1, videos: 0, audios: 0 }).map((x) => x.n), [2, 1]);
    assert.equal(attachmentKind("application/pdf"), "DOCUMENT");
    assert.equal(attachmentKind("video/quicktime"), "VIDEO");
    assert.equal(attachmentKind("audio/mpeg"), "AUDIO");
  });
});
