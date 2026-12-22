import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneSegments, captionCues, editOf, ffmpegArgs, filterPath, frameFor, keptRange, toSrt, toVtt } from "./film";

describe("film assembly", () => {
  it("reads scene edits with safe defaults", () => {
    assert.deepEqual(editOf(null), { include: true, trimStart: 0, trimEnd: 0, inserts: [] });
    assert.deepEqual(editOf({ include: false, trimStart: "1.5" }), { include: false, trimStart: 1.5, trimEnd: 0, inserts: [] });
    assert.deepEqual(editOf({ trimStart: -3 }), { include: true, trimStart: 0, trimEnd: 0, inserts: [] }, "a bad edit falls back to the whole clip");
  });

  it("keeps at least a second of every clip, whatever the trims", () => {
    assert.deepEqual(keptRange(10, { trimStart: 1, trimEnd: 2 }), { start: 1, length: 7 });
    assert.deepEqual(keptRange(5, { trimStart: 4.5, trimEnd: 0 }), { start: 4, length: 1 });
    assert.deepEqual(keptRange(5, { trimStart: 3, trimEnd: 3 }), { start: 3, length: 1 });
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

describe("pictures and clips put into a scene", () => {
  const edit = { trimStart: 1, trimEnd: 1 };

  it("cuts the clip at the insert's second and carries on after it", () => {
    // A 10 s clip with 1 s trimmed from each end keeps 1..9; a picture at 3 s plays after 1..4.
    const segs = sceneSegments({ duration: 10 }, edit, [{ id: "p", kind: "IMAGE", at: 3, seconds: 2 }]);
    assert.deepEqual(segs, [
      { from: "clip", start: 1, length: 3, still: false, fade: false },
      { from: "insert", insertId: "p", start: 0, length: 2, still: true, fade: true },
      { from: "clip", start: 4, length: 5, still: false, fade: false },
    ]);
  });

  it("plays inserts in time order, puts the ones with no second after the clip, and keeps a clip's own length", () => {
    const segs = sceneSegments({ duration: 10 }, { trimStart: 0, trimEnd: 0 }, [
      { id: "late", kind: "VIDEO", at: null, seconds: null, duration: 4 },
      { id: "b", kind: "VIDEO", at: 6, seconds: 2, duration: 5 },
      { id: "a", kind: "IMAGE", at: 2, seconds: null },
    ]);
    assert.deepEqual(segs.map((s) => [s.from, s.insertId ?? "", s.start, s.length]), [
      ["clip", "", 0, 2],
      ["insert", "a", 0, 3],
      ["clip", "", 2, 4],
      ["insert", "b", 0, 2],
      ["clip", "", 6, 4],
      ["insert", "late", 0, 4],
    ]);
  });

  it("keeps a point past the clip's end at the end, and makes a clip-less scene of its inserts", () => {
    const past = sceneSegments({ duration: 5 }, { trimStart: 0, trimEnd: 0 }, [{ id: "x", kind: "IMAGE", at: 30, seconds: 1 }]);
    assert.deepEqual(past.map((s) => s.from), ["clip", "insert"]);
    const only = sceneSegments(null, { trimStart: 0, trimEnd: 0 }, [{ id: "a", kind: "IMAGE", at: 5, seconds: null }, { id: "b", kind: "VIDEO", at: null, seconds: 20, duration: 6 }]);
    assert.deepEqual(only.map((s) => [s.insertId, s.length]), [["a", 3], ["b", 6]]);
  });

  it("loops a picture, gives it a slow push-in, and fades inserts in and out", () => {
    const args = ffmpegArgs(
      [
        { path: "/c/clip.mp4", start: 0, length: 4, hasAudio: true },
        { path: "/c/pic.png", start: 0, length: 3, hasAudio: false, still: true, fade: true },
      ],
      { width: 1080, height: 1920 },
      "/c/out.mp4",
    );
    const joined = args.join(" ");
    assert.match(joined, /-loop 1 -framerate 30 -t 3 -i \/c\/pic\.png/);
    assert.match(joined, /-ss 0 -t 4 -i \/c\/clip\.mp4/);
    const filter = args[args.indexOf("-filter_complex") + 1]!;
    assert.match(filter, /\[1:v\][^;]*zoompan=z='1\+0\.06\*on\/90'[^;]*fade=t=in:st=0:d=0\.35,fade=t=out:st=2\.65:d=0\.35/);
    assert.doesNotMatch(filter.split(";")[0]!, /fade|zoompan/, "the scene's own clip is not faded");
    assert.match(filter, /concat=n=2:v=1:a=1/);
  });
});
