import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { clip, comicEdition, lookLabel, sceneLabel, storyboardEdition, type EditionInput } from "./storybook-editions";

const scene = (n: number, over: Partial<EditionInput["scenes"][number]> = {}): EditionInput["scenes"][number] => ({
  position: n,
  title: `Scene ${n} title`,
  place: "",
  summary: `What happens in scene ${n}.`,
  action: "",
  visual: "A bright lab.",
  dialogue: [],
  narration: null,
  pictureKey: null,
  ...over,
});

const input: EditionInput = {
  title: "Working title",
  book: {
    title: "The Curse of the Forgotten City",
    logline: "Five teenagers follow a hologram.",
    premise: "A long premise about a hidden city.",
    setting: { place: "Nairobi, Kenya", time: "Today", world: "" },
    characters: [
      { name: "Amara", role: "Leader", want: "", flaw: "", look: "", voice: "", arc: "Learns to trust the team." },
      { name: "KITO", role: "Robot", want: "Help", flaw: "", look: "", voice: "", arc: "" },
    ],
    tagline: "Africa builds.",
    blueprint: { look: "Golden horizon cinema. Warm and bright", music: "", notes: "" },
    resolution: "They find the next coordinates.",
  },
  scenes: [
    scene(1, { place: "Nairobi innovation lab", pictureKey: "a.jpg", dialogue: [{ speaker: "Amara", line: "We make it happen." }] }),
    scene(2, { place: "Nairobi innovation lab", narration: "That night", dialogue: [1, 2, 3, 4].map((i) => ({ speaker: "Amara", line: `Line ${i}` })) }),
    scene(3, { pictureKey: "c.jpg" }),
  ],
  cast: [{ name: "amara", role: "Leader", arc: "", pictureKey: "amara.jpg" }],
  brandName: "VR Labs Africa",
  maker: "Tari Studio",
};

describe("storybook editions", () => {
  it("lays out the realistic storyboard: cover from the first picture, a production table, a heading per scene", () => {
    const p = storyboardEdition(input);
    assert.equal(p.cover.pictureKey, "a.jpg");
    assert.equal(p.cover.kicker, "REALISTIC VISUAL EDITION • VR LABS AFRICA");
    assert.deepEqual(p.opening.table, [
      ["Production", "VR Labs Africa"],
      ["Core characters", "Amara, KITO"],
      ["Visual style", "Golden horizon cinema"],
    ]);
    assert.equal(p.scenes[0]!.heading, "SCENE 1 — SCENE 1 TITLE");
    assert.equal(p.scenes[0]!.label, "Nairobi innovation lab");
    // A scene with no place of its own takes the story's, in a few words.
    assert.equal(p.scenes[2]!.label, "Nairobi");
  });

  it("lays out the comic: cast with portraits by name, captions only where the place changes, at most three bubbles", () => {
    const c = comicEdition(input);
    assert.equal(c.cover.kicker, "VR LABS AFRICA PRESENTS");
    assert.equal(c.cast[0]!.label, "AMARA — LEADER");
    assert.equal(c.cast[0]!.pictureKey, "amara.jpg");
    assert.equal(c.cast[1]!.pictureKey, null);
    assert.equal(c.cast[1]!.line, "Help");
    assert.equal(c.chapters[0]!.caption, "NAIROBI INNOVATION LAB.");
    assert.equal(c.chapters[1]!.caption, null);
    assert.equal(c.chapters[2]!.caption, "NAIROBI.");
    assert.equal(c.chapters[1]!.bubbles.length, 3);
    assert.equal(c.chapters[1]!.narration, "That night");
    assert.equal(c.ending.tagline, "Africa builds.");
  });

  it("uses the product's name when there is no brand", () => {
    assert.equal(storyboardEdition({ ...input, brandName: null }).opening.table[0]![1], "Tari Studio");
  });

  it("cuts long text at a word", () => {
    assert.equal(clip("one two three four five", 14), "one two three…");
    assert.equal(clip("short", 14), "short");
    assert.equal(lookLabel(""), "");
    assert.equal(sceneLabel({ place: "  Rift Valley escarpment. " }, input.book), "Rift Valley escarpment");
  });
});
