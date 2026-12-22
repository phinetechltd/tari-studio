import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkScript, cleanConcept, conceptPrompt, conceptText, studioRequestFrom, studioRequestSummary } from "./studio-request";

const script = {
  title: "Fresh every morning",
  scenes: [
    { start: 0, end: 5, visual: "A shopkeeper opens her stall at sunrise", onScreenText: ["Fresh every morning"] },
    { start: 5, end: 12, visual: "A customer pays with M-Pesa", dialogue: [{ speaker: "Amina", line: "Asante!" }], voiceover: "Fresh, fast, fair." },
  ],
  tagline: "Fresh every morning",
};

const concept = {
  title: "Morning rush",
  hook: "An alarm, then a race to the shop",
  idea: "A quick, funny ad about never running out of bread.",
  visuals: ["Alarm at dawn", "", "A dash through the estate", "The bread saves the morning"],
  callToAction: "Order on WhatsApp",
  kind: "video",
  seconds: 15,
  aspectRatio: "9:16",
};

describe("scripts the assistant writes", () => {
  it("checks a script and times the video to it", () => {
    const r = checkScript(script);
    assert.ok(!("error" in r));
    assert.equal(r.script.scenes.length, 2);
    assert.equal(r.seconds, 12);
  });

  it("trims scenes past the asked length and refuses an empty script with a reason", () => {
    const r = checkScript(script, 8);
    assert.ok(!("error" in r));
    assert.equal(r.script.scenes[1]!.end, 8);
    const bad = checkScript({ scenes: [] });
    assert.ok("error" in bad && /1 to 8 timed scenes/.test(bad.error));
    assert.ok("error" in checkScript("not a script"));
  });
});

describe("concepts the assistant drafts", () => {
  it("tidies blank beats and reads as text", () => {
    const c = cleanConcept(concept);
    assert.ok(c);
    assert.equal(c.visuals.length, 3);
    assert.match(conceptText(c), /^Morning rush \(15-second video, 9:16\)/);
    assert.match(conceptText(c), /Ends with: Order on WhatsApp/);
    assert.match(conceptPrompt(c), /An alarm, then a race to the shop\. A quick, funny ad/);
  });

  it("refuses a concept without a hook or visuals", () => {
    assert.equal(cleanConcept({ title: "x" }), null);
    assert.equal(cleanConcept({ ...concept, visuals: [] }), null);
  });
});

describe("a ready-to-generate request for the Studio", () => {
  it("defaults to a vertical 10-second video and a square image", () => {
    const v = studioRequestFrom({ prompt: "a tea stall at dawn" });
    assert.equal(v.mode, "video");
    assert.equal(v.seconds, 10);
    assert.equal(v.aspectRatio, "9:16");
    assert.equal(v.startFrom, "words");
    const i = studioRequestFrom({ mode: "image", prompt: "a tea stall at dawn", seconds: 20 });
    assert.equal(i.seconds, null, "an image has no length");
    assert.equal(i.aspectRatio, "1:1");
  });

  it("times a script's video to the script, unless a length is given", () => {
    const r = studioRequestFrom({ mode: "video", prompt: "fresh bread ad", script });
    assert.equal(r.seconds, 12);
    assert.equal(r.script?.scenes.length, 2);
    assert.equal(studioRequestFrom({ prompt: "fresh bread ad", script, seconds: 15 }).seconds, 15);
  });

  it("refuses a script on a picture, and a broken script, in words the model can fix", () => {
    assert.throws(() => studioRequestFrom({ mode: "image", prompt: "fresh bread ad", script }), /script makes a video/);
    assert.throws(() => studioRequestFrom({ prompt: "fresh bread ad", script: { scenes: [] } }), /timed scenes/);
    assert.throws(() => studioRequestFrom({ prompt: "fresh bread ad", concept: { title: "x" } }), /concept needs/);
  });

  it("takes the concept's shape and length, keeps the references, and starts animate from a picture", () => {
    const r = studioRequestFrom({ prompt: "morning rush ad", concept: { ...concept, aspectRatio: "1:1", seconds: 20 }, brandId: "b1", characterIds: ["c1", "c1", "c2"], modelKey: "seedance-2.5" });
    assert.equal(r.aspectRatio, "1:1");
    assert.equal(r.seconds, 20);
    assert.equal(r.brandId, "b1");
    assert.deepEqual(r.characterIds, ["c1", "c2"]);
    assert.equal(r.modelKey, "seedance-2.5");
    assert.equal(studioRequestFrom({ mode: "animate", prompt: "the product spins" }).startFrom, "picture");
  });

  it("refuses lengths and shapes no model makes", () => {
    assert.throws(() => studioRequestFrom({ prompt: "a tea stall at dawn", seconds: 90 }));
    assert.throws(() => studioRequestFrom({ prompt: "a tea stall at dawn", aspectRatio: "21:9" }));
    assert.throws(() => studioRequestFrom({ prompt: "tea" }));
    assert.throws(() => studioRequestFrom({ prompt: "a tea stall", characterIds: ["a", "b", "c", "d"] }));
  });

  it("tells the person what Apply does and that nothing is charged before Generate", () => {
    const r = studioRequestFrom({ prompt: "fresh bread ad", script });
    const s = studioRequestSummary(r, { credits: 66, model: "Seedance 2.5", uses: ["brand Mama Mboga"] });
    assert.match(s, /^Prepare a 12-second 9:16 video that follows the script \(2 scenes\) in the Studio on Seedance 2\.5, about 66 credits\./);
    assert.match(s, /Uses: brand Mama Mboga\./);
    assert.match(s, /Nothing is charged until you press Generate there\./);
  });
});
