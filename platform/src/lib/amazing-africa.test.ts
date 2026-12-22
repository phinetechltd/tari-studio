import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AMAZING_AFRICA } from "./amazing-africa";
import { developSystem, directionsSystem, sceneRewriteSystem, storyInputSchema } from "./narrative";
import { directorSystem, scriptWriterSystem, type DirectorBrief } from "./prompt-recipes";

const brief = (over: Partial<DirectorBrief> = {}): DirectorBrief =>
  ({ mode: "video", family: "seedance", seconds: 10, aspectRatio: "9:16", startFrame: false, modelKey: "seedance-2.5", purpose: "studio", idea: "An ad for a VR science lab for schools", ...over }) as DirectorBrief;

const story = storyInputSchema.parse({ idea: "Students discover chemistry in a VR lab", genres: ["african-comedy"], format: "short" });
const has = (text: string) => AMAZING_AFRICA.slice(1).every((rule) => text.includes(rule));

describe("Amazing Africa by default", () => {
  it("is in the director's instructions for every model, not only the African ones", () => {
    for (const family of ["seedance", "soul", "kling", "wan", "ideogram"] as const) {
      const media = family === "soul" || family === "ideogram" ? "image" : "video";
      assert.ok(has(directorSystem(brief({ family, mode: media, seconds: media === "video" ? 10 : null }))), family);
    }
    assert.ok(has(directorSystem(brief({ modelKey: "ak1" }))), "AK1 too");
  });

  it("is in the script writer's and every Story Studio writer's instructions", () => {
    assert.ok(has(scriptWriterSystem({ seconds: 15, choices: null, modelKey: null })));
    assert.ok(has(directionsSystem(story)));
    assert.ok(has(developSystem(story)));
    assert.ok(has(sceneRewriteSystem(story)));
  });

  it("asks for bright light and joyful people, and rules out the poverty and broken-equipment stereotype", () => {
    const rules = AMAZING_AFRICA.join(" ");
    assert.match(rules, /bright, sunlit and well exposed/);
    assert.match(rules, /Never dim, grey, murky, gloomy or underexposed/);
    assert.match(rules, /happy, confident, loving people/);
    assert.match(rules, /broken or makeshift equipment/);
    assert.match(rules, /labs with intact, gleaming equipment/);
    assert.match(rules, /the person's own words win/);
  });

  it("no longer opens scripts on a struggle or asks AK1 for worn settings", () => {
    const script = scriptWriterSystem({ seconds: 15, choices: null, modelKey: null });
    assert.doesNotMatch(script, /moment or struggle/);
    assert.doesNotMatch(directorSystem(brief({ modelKey: "ak1" })), /worn tiles/);
  });
});
