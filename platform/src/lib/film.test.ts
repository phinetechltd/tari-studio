import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { captionCues, editOf, ffmpegArgs, filterPath, frameFor, keptRange, toSrt, toVtt } from "./film";

describe("film assembly", () => {
  it("reads scene edits with safe defaults", () => {
    assert.deepEqual(editOf(null), { include: true, trimStart: 0, trimEnd: 0 });
    assert.deepEqual(editOf({ include: false, trimStart: "1.5" }), { include: false, trimStart: 1.5, trimEnd: 0 });
    assert.deepEqual(editOf({ trimStart: -3 }), { include: true, trimStart: 0, trimEnd: 0 }, "a bad edit falls back to the whole clip");
  });

  it("keeps at least a second of every clip, whatever the trims", () => {
    assert.deepEqual(keptRange(10, { include: true, trimStart: 1, trimEnd: 2 }), { start: 1, length: 7 });
    assert.deepEqual(keptRange(5, { include: true, trimStart: 4.5, trimEnd: 0 }), { start: 4, length: 1 });
    assert.deepEqual(keptRange(5, { include: true, trimStart: 3, trimEnd: 3 }), { start: 3, length: 1 });
  });

  it("frames each shape", () => {
    assert.deepEqual(frameFor("9:16"), { width: 1080, height: 1920 });
    assert.deepEqual(frameFor("16:9"), { width: 1920, height: 1080 });
    assert.deepEqual(frameFor("1:1"), { width: 1080, height: 1080 });
  });

  it("times captions from the script across each scene, in order", () => {
    const cues = captionCues([
      { at: 0, length: 6, narration: "It began with a missing shilling.", dialogue: [{ speaker: "Amina", line: "Pesa iko wapi?" }] },
      { at: 6, length: 4, narration: null, dialogue: [] },
      { at: 10, length: 5, dialogue: [{ speaker: "Kofi", line: "I was protecting you, and I should have told you everything from the start." }] },
    ]);
    assert.equal(cues.length, 3);
    assert.deepEqual(cues.map((c) => [c.start, c.end]), [[0, 3], [3, 6], [10, 15]]);
    assert.match(cues[2]!.text, /\n/, "a long line wraps onto two lines");
    const srt = toSrt(cues);
    assert.match(srt, /^1\n00:00:00,000 --> 00:00:03,000\nIt began with a missing shilling\.\n/);
    assert.match(srt, /3\n00:00:10,000 --> 00:00:15,000\n/);
    const vtt = toVtt(cues);
    assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> 00:00:03\.000\n/);
  });

  it("builds one ffmpeg command: trims, letterboxing, silent tracks, concat, optional captions", () => {
    const args = ffmpegArgs(
      [
        { path: "/s/a.mp4", start: 1, length: 7, hasAudio: true },
        { path: "/s/b.mp4", start: 0, length: 5, hasAudio: false },
      ],
      frameFor("9:16"),
      "/s/out.mp4",
      { captionsPath: "C:\\films\\x.srt" },
    );
    const s = args.join(" ");
    assert.match(s, /-ss 1 -t 7 -i \/s\/a\.mp4 -ss 0 -t 5 -i \/s\/b\.mp4 -f lavfi -t 5 -i anullsrc=r=48000:cl=stereo/);
    const graph = args[args.indexOf("-filter_complex") + 1]!;
    assert.match(graph, /\[0:v\]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920/);
    assert.match(graph, /\[0:a\]aresample=48000/);
    assert.match(graph, /\[2:a\]aresample=48000/, "the silent clip takes its sound from the generated silence");
    assert.match(graph, /\[v0\]\[a0\]\[v1\]\[a1\]concat=n=2:v=1:a=1\[vj\]\[aj\]/);
    assert.match(graph, /subtitles='C\\:\/films\/x\.srt'/);
    assert.equal(args[args.indexOf("-map") + 1], "[vc]");
    assert.equal(args.at(-1), "/s/out.mp4");
    assert.doesNotMatch(ffmpegArgs([{ path: "a", start: 0, length: 4, hasAudio: true }], frameFor("16:9"), "o").join(" "), /subtitles/);
    assert.throws(() => ffmpegArgs([], frameFor("16:9"), "o"));
    assert.equal(filterPath("/a/b's.srt"), "/a/b\\'s.srt");
  });
});
