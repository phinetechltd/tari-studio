import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { choicePhrases, directorSystem, parseDirectorReply, scriptWriterSystem, studioChoicesSchema, type DirectorBrief } from "./prompt-recipes";
import { STORY_GROUPS, STORY_STYLES, storyDirectorLines, storyForRotation, storyMenu, storyStyle, storyStylesFor } from "./story-styles";

const brief = (over: Partial<DirectorBrief> = {}): DirectorBrief => ({
  mode: "video",
  family: "seedance",
  seconds: 10,
  aspectRatio: "9:16",
  startFrame: false,
  idea: "a Friday offer at Mama Chai",
  ...over,
});

describe("story styles", () => {
  it("is a complete library: unique keys, every group used, every field written", () => {
    const keys = STORY_STYLES.map((s) => s.key);
    assert.equal(new Set(keys).size, keys.length);
    for (const g of STORY_GROUPS) assert.ok(STORY_STYLES.some((s) => s.group === g), g);
    for (const s of STORY_STYLES) {
      assert.ok(s.label.trim().length > 2, `${s.key}.label`);
      for (const f of ["summary", "inspiredBy", "structure", "craft", "voice", "sound", "local", "recipe"] as const) assert.ok(s[f].trim().length > 10, `${s.key}.${f}`);
      assert.ok(s.media.length > 0, s.key);
      assert.match(s.key, /^[a-z0-9-]+$/);
    }
    assert.ok(STORY_STYLES.length >= 20);
  });

  it("offers video-only styles to video and the rest to both, and rotates without repeating early", () => {
    const images = storyStylesFor("IMAGE");
    const videos = storyStylesFor("VIDEO");
    assert.ok(videos.length > images.length);
    assert.ok(images.every((s) => s.media.includes("IMAGE")));
    const seen = new Set<string>();
    for (let n = 0; n < images.length; n++) seen.add(storyForRotation(n, "IMAGE").key);
    assert.equal(seen.size, images.length);
    assert.equal(storyForRotation(-1, "VIDEO").key, videos[videos.length - 1]!.key);
  });

  it("is a Studio choice the composed prompt and the director both honour", () => {
    assert.ok(studioChoicesSchema.safeParse({ story: "hadithi" }).success);
    assert.equal(studioChoicesSchema.safeParse({ story: "tarantino" }).success, false);
    const phrases = choicePhrases({ story: "nairobi-hustle" }, "VIDEO");
    assert.ok(phrases.some((p) => p.includes("Nairobi hustle")));

    const chosen = directorSystem(brief({ choices: { story: "symmetry" } }));
    assert.match(chosen, /STORY STYLE: "Symmetry and whimsy"/);
    assert.match(chosen, /STORYTELLING/);
    assert.match(chosen, /"story": string/);
    assert.doesNotMatch(chosen, /Menu \(key: name/);

    const open = directorSystem(brief());
    assert.match(open, /none was chosen. Pick ONE from this menu/);
    assert.match(open, /hadithi: Hadithi: the folktale/);
    assert.doesNotMatch(open, /musical: Musical spectacle.*\n[\s\S]*STORY STYLE: "/);

    // A picture gets the implied-moment version, never a video-only style.
    const image = directorSystem(brief({ mode: "image", family: "soul", seconds: null, aspectRatio: "1:1" }));
    assert.match(image, /implies the story's key moment|Pick ONE from this menu/);
    assert.doesNotMatch(storyMenu("IMAGE"), /kinetic:/);

    // Continuing or changing a clip keeps its story: rules only, no menu.
    const extend = directorSystem(brief({ mode: "extend" }));
    assert.match(extend, /STORYTELLING/);
    assert.doesNotMatch(extend, /STORY STYLE/);
  });

  it("reads the style the director picked back, dropping made-up names", () => {
    const ok = parseDirectorReply('{"prompt":"A clear shot of chai steam at dawn.","story":"Hadithi","sessionNotes":""}', 2000);
    assert.equal(ok?.story, "hadithi");
    const bad = parseDirectorReply('{"prompt":"A clear shot of chai steam at dawn.","story":"spielberg"}', 2000);
    assert.equal(bad?.story, null);
  });

  it("gives the script writer the same story craft", () => {
    const sys = scriptWriterSystem({ seconds: 20, choices: { story: "pitch" } });
    assert.match(sys, /STORY STYLE: "The pitch"/);
    assert.match(sys, /Structure:/);
    assert.ok(storyDirectorLines(storyStyle("pitch")!, "VIDEO").length >= 6);
  });
});
