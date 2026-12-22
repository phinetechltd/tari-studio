import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneSchema } from "./narrative";
import { pdfSafe, storybookBlocks, storybookFileName, wrapText, type BookInput } from "./storybook";

const scene = (position: number, extra: Record<string, unknown> = {}, pictureKey: string | null = null) => ({
  ...sceneSchema.parse({ title: `Scene title ${position}`, visual: `What we see in ${position}`, dialogue: [{ speaker: "Amina", line: "Twende!" }], seconds: 8, ...extra }),
  position,
  pictureKey,
});

const input: BookInput = {
  title: "Working title",
  book: {
    title: "The Last Matatu",
    logline: "A driver keeps a promise.",
    premise: "Wanjiru must get the last passenger home before midnight.",
    theme: "keeping a promise",
    setting: { place: "Nairobi CBD", time: "a rainy evening", world: "" },
    characters: [{ name: "Wanjiru", role: "driver", want: "home", flaw: "", look: "yellow raincoat", voice: "", arc: "" }],
    conflict: "The rain, a rival, and a broken wiper.",
    progression: [{ beat: "Setup", summary: "The last trip of the night." }],
    climax: "She drives through the flood.",
    resolution: "The passenger gets home.",
    tagline: "Every promise, every stop.",
    blueprint: { look: "Warm neon", music: "Benga", notes: "" },
  },
  scenes: [scene(1, {}, "assets/o/p1.png"), scene(2, { narration: "Midnight came fast.", onScreenText: ["MIDNIGHT"] })],
  brandName: "Mama Chai",
  formatLabel: "Ad",
  aspectRatio: "9:16",
  totalSeconds: 16,
};

describe("the storybook as a document", () => {
  it("opens with a cover, then the story, then a page per scene and the ending", () => {
    const blocks = storybookBlocks(input);
    assert.deepEqual(blocks.slice(0, 3), [
      { type: "subtitle", text: "Mama Chai presents" },
      { type: "title", text: "The Last Matatu" },
      { type: "paragraph", text: "A driver keeps a promise." },
    ]);
    const headings = blocks.filter((b) => b.type === "heading").map((b) => (b as { text: string }).text);
    assert.deepEqual(headings, ["The premise", "The characters", "The world", "The conflict", "Scene 1: Scene title 1", "Scene 2: Scene title 2", "Climax and resolution", "Production"]);
    // Each scene starts on a new page.
    const i1 = blocks.findIndex((b) => b.type === "heading" && b.text.startsWith("Scene 1"));
    assert.equal(blocks[i1 - 1]!.type, "pageBreak");
  });

  it("puts the scene's picture, lines, narration and on-screen words on its page, and leaves out what is empty", () => {
    const blocks = storybookBlocks(input);
    assert.ok(blocks.some((b) => b.type === "picture" && b.ref === "assets/o/p1.png"));
    assert.equal(blocks.filter((b) => b.type === "picture").length, 1, "only the drawn scene has a picture");
    assert.ok(blocks.some((b) => b.type === "line" && b.speaker === "Amina" && b.text === "Twende!"));
    assert.ok(blocks.some((b) => b.type === "field" && b.label === "Narrator" && b.text === "Midnight came fast."));
    assert.ok(blocks.some((b) => b.type === "field" && b.label === "On screen" && b.text === "“MIDNIGHT”"));
    assert.ok(!blocks.some((b) => b.type === "field" && b.label === "World"), "an empty world is not printed");
    assert.ok(blocks.some((b) => b.type === "field" && b.label === "Length" && b.text === "16 seconds in 2 scenes"));
  });

  it("names the file after the title", () => {
    assert.equal(storybookFileName("The Last Matatu: Part 1!", "pdf"), "The-Last-Matatu-Part-1.pdf");
    assert.equal(storybookFileName("¡¿?", "docx"), "storybook.docx");
  });

  it("keeps only text the PDF fonts can draw", () => {
    assert.equal(pdfSafe("“Habari” – café, 100 KES…"), "“Habari” – café, 100 KES…");
    assert.equal(pdfSafe("Tea ☕ time 🚐"), "Tea  time ");
    assert.equal(pdfSafe("Ā ŋ"), "A ");
  });

  it("wraps words to the width, breaking a word longer than a line", () => {
    const w = (s: string) => s.length;
    assert.deepEqual(wrapText("one two three four", 9, w), ["one two", "three", "four"]);
    assert.deepEqual(wrapText("abcdefghijkl", 5, w), ["abcde", "fghij", "kl"]);
    assert.deepEqual(wrapText("first\nsecond", 20, w), ["first", "second"]);
  });
});
