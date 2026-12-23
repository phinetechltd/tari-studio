import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bookSeconds,
  developInput,
  developSystem,
  directionsInput,
  directionsSystem,
  formatOf,
  GENRES,
  parseBook,
  parseDirections,
  parseSceneRewrite,
  sceneToScript,
  STORY_FORMATS,
  storyInputSchema,
  STRUCTURES,
  TECHNIQUES,
} from "./narrative";

const input = storyInputSchema.parse({ idea: "A young founder finds her partner is sabotaging the company.", genres: ["african-comedy", "mystery"], techniques: ["delayed-revelation"], format: "short" });

describe("the Narrative DNA library", () => {
  it("covers the brief: 21 genres, 12 structures, techniques, four formats, unique keys", () => {
    assert.equal(GENRES.length, 21);
    assert.equal(STRUCTURES.length, 12);
    assert.ok(TECHNIQUES.length >= 16);
    assert.equal(STORY_FORMATS.length, 4);
    for (const list of [GENRES, STRUCTURES, TECHNIQUES, STORY_FORMATS]) {
      const keys = list.map((x) => x.key);
      assert.equal(new Set(keys).size, keys.length);
    }
    assert.ok(STRUCTURES.every((s) => s.beats.length >= 3));
    assert.equal(formatOf("nope").key, "short");
  });

  it("validates what a person sends: genres combine up to three, defaults fill the rest", () => {
    assert.equal(input.structure, "three-act");
    assert.equal(input.controls.pacing, 3);
    assert.equal(input.language, "en-KE");
    assert.equal(storyInputSchema.safeParse({ ...input, genres: [] }).success, false);
    assert.equal(storyInputSchema.safeParse({ ...input, genres: ["mystery", "horror", "action", "fantasy"] }).success, false);
    assert.equal(storyInputSchema.safeParse({ ...input, genres: ["telenovela"] }).success, false);
    assert.equal(storyInputSchema.safeParse({ ...input, idea: "short" }).success, false);
  });

  it("tells the writers the craft, the format, the language and the originality rules", () => {
    const d = directionsSystem(input);
    assert.match(d, /story developer/);
    assert.match(d, /African comedy: /);
    assert.match(d, /the first leads/);
    assert.match(d, /Delayed revelation: /);
    assert.match(d, /30 to 90 seconds, 3 to 7 scenes/);
    assert.match(d, /never reproduce their plots, scenes, dialogue, characters/);
    assert.match(d, /"directions":/);
    const dev = developSystem(input);
    assert.match(dev, /head writer/);
    assert.match(dev, /each scene 4 to 30 seconds/);
    assert.match(dev, /English as Kenyans speak it/);
    assert.match(dev, /"scenes":/);
    const data = directionsInput(input, { brand: { name: "Mama Chai", voice: "Warm" }, characters: [{ name: "Amina", description: "28, green blazer" }] });
    assert.match(data, /<idea>[\s\S]*<brand>[\s\S]*Name: Mama Chai[\s\S]*<cast>/);
    const di = developInput(input, { title: "T", logline: "L long enough", genres: [], structure: "", techniques: [], hook: "", twist: "", ending: "", tone: "", whyItWorks: "" }, "set it in Mombasa", {});
    assert.match(di, /<note_from_the_person>\nset it in Mombasa/);
  });

  it("reads directions, a storybook and a rewritten scene, keeping only well-formed parts", () => {
    const dirs = parseDirections('<think>x</think>{"directions":[{"title":"A","logline":"One who wants a thing"},{"title":""},{"title":"B","logline":"Two who want things"}]}');
    assert.deepEqual(dirs?.map((d) => d.title), ["A", "B"]);
    assert.equal(parseDirections("no json"), null);

    const scene = { title: "S", visual: "A kiosk at dawn", seconds: 90, dialogue: [{ speaker: "Amina", line: "Habari" }] };
    const book = parseBook(JSON.stringify({ title: "T", premise: "A long enough premise.", characters: [{ name: "Amina", look: "28" }], scenes: Array.from({ length: 9 }, () => scene) }), "short");
    assert.ok(book);
    assert.equal(book!.scenes.length, 7, "kept to the format's most scenes");
    assert.equal(book!.scenes[0]!.seconds, 30, "a scene is at most one clip");
    assert.equal(bookSeconds(book!.scenes), 210);
    assert.equal(parseBook('{"title":"T","premise":"x","characters":[],"scenes":[]}', "short"), null);

    const rw = parseSceneRewrite('{"scene":{"title":"New","visual":"Rain on mabati","seconds":2}}');
    assert.equal(rw?.seconds, 4);
  });

  it("makes a scene into the Studio's script, with the cast's looks and the scene's words", () => {
    const script = sceneToScript(
      { title: "Dawn", place: "", beat: "Setup", summary: "", characters: ["Amina"], action: "She counts coins.", dialogue: [{ speaker: "Amina", line: "Pesa iko wapi?" }], narration: "It began with a missing shilling.", visual: "A juice bar at dawn.", camera: "slow push-in", lighting: "soft", audio: "blender hum", onScreenText: ["Day 1"], seconds: 12, transition: "cut", emotion: "worry" },
      [{ name: "Amina", look: "28, green kitenge blazer" }, { name: "Otieno", look: "32, beard" }],
    );
    assert.equal(script.scenes.length, 1);
    const s = script.scenes[0]!;
    assert.equal(s.end, 12);
    assert.match(s.visual, /A juice bar at dawn\. She counts coins\. Camera: slow push-in/);
    assert.match(s.visual, /Amina \(28, green kitenge blazer\)/);
    assert.doesNotMatch(s.visual, /Otieno/);
    assert.equal(s.voiceover, "It began with a missing shilling.");
    assert.deepEqual(s.dialogue, [{ speaker: "Amina", line: "Pesa iko wapi?" }]);
    assert.deepEqual(s.onScreenText, ["Day 1"]);
  });
});
