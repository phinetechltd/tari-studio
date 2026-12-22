import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  choicePhrases,
  directorInput,
  directorSystem,
  fillRecipe,
  hasSlots,
  parseDirectorReply,
  parseScriptReply,
  platformAspect,
  scriptSeconds,
  scriptText,
  scriptToPrompt,
  scriptWriterSystem,
  slotsIn,
  studioChoicesSchema,
  targetLength,
  type DirectorBrief,
} from "./prompt-recipes";
import { cleanReasons, feedbackSchema } from "./studio-feedback";

const brief = (over: Partial<DirectorBrief> = {}): DirectorBrief => ({
  mode: "image",
  family: "soul",
  seconds: null,
  aspectRatio: "1:1",
  startFrame: false,
  idea: "a mother pours tea for her children",
  ...over,
});

describe("prompt recipes", () => {
  it("fills a template's slots and drops the ones nothing was picked for, with their joining words", () => {
    const recipe = "A photo of {{product}} for {{brand}}, {{idea}}, with {{colours}} accents.";
    assert.equal(fillRecipe(recipe, { product: "Kericho Gold", brand: "Mama Foods", idea: "at breakfast", colours: "green and gold" }), "A photo of Kericho Gold for Mama Foods, at breakfast, with green and gold accents.");
    assert.equal(fillRecipe("A photo of {{product}} for {{brand}}, {{idea}}.", { product: "Kericho Gold", idea: "at breakfast" }), "A photo of Kericho Gold, at breakfast.");
    assert.equal(fillRecipe("{{unknown}} {{idea}}", { idea: "a quiet street" }), "a quiet street");
    assert.equal(fillRecipe("({{product_details}}) {{idea}}", { idea: "tea" }), "tea", "empty brackets go too");
  });

  it("knows a recipe from plain text, and which slots it uses", () => {
    assert.equal(hasSlots("Warm light, candid"), false);
    assert.equal(hasSlots("Warm light {{ product }}"), true);
    assert.deepEqual(slotsIn("{{product}} and {{brand}} and {{product}} {{nope}}").sort(), ["brand", "product"]);
  });

  it("turns Studio choices into short phrases, camera only for video", () => {
    const c = { style: "cinematic", shot: "closeup", camera: "orbit", platform: "tiktok", avoid: "writing on the picture." } as const;
    const image = choicePhrases(c, "IMAGE").join(" | ");
    const video = choicePhrases(c, "VIDEO").join(" | ");
    assert.match(image, /cinematic lighting/);
    assert.doesNotMatch(image, /orbit/, "no camera move on a still image");
    assert.match(video, /orbit around the subject/);
    assert.match(video, /avoid: writing on the picture$/);
    assert.deepEqual(choicePhrases(null, "VIDEO"), []);
  });

  it("only accepts known choices", () => {
    assert.equal(studioChoicesSchema.safeParse({ style: "cinematic", exact: true }).success, true);
    assert.equal(studioChoicesSchema.safeParse({ style: "vaporwave" }).success, false);
    assert.equal(studioChoicesSchema.safeParse({ avoid: "x".repeat(301) }).success, false);
  });

  it("maps a platform to the shape it needs, or the nearest the model takes", () => {
    assert.equal(platformAspect("tiktok", ["1:1", "9:16", "16:9"]), "9:16");
    assert.equal(platformAspect("feed", ["1:1", "9:16", "16:9"]), "9:16", "no 3:4 on this model: the nearest portrait");
    assert.equal(platformAspect("youtube", ["1:1"]), "1:1");
    assert.equal(platformAspect("tiktok", null), null, "a model that picks its own shape");
    assert.equal(platformAspect(null, ["1:1"]), null);
  });

  it("writes a recipe per kind of output, with the rules that keep it safe and on-brand", () => {
    const image = directorSystem(brief());
    assert.match(image, /AI image model/);
    assert.match(image, /Never invent prices/);
    assert.match(image, /REPLY with ONLY compact JSON/);
    assert.match(image, /square 1:1 frame/);
    assert.match(image, new RegExp(`at most ${targetLength("image")} characters`));

    const short = directorSystem(brief({ mode: "video", family: "seedance", seconds: 5, aspectRatio: "9:16" }));
    assert.match(short, /one continuous 5-second shot/);
    assert.match(short, /ambient sound/, "Seedance makes sound");
    const silent = directorSystem(brief({ mode: "video", family: "hailuo", seconds: 10, aspectRatio: "9:16" }));
    assert.match(silent, /silent clips/);
    assert.match(silent, /model chooses the frame shape/);
    assert.match(directorSystem(brief({ mode: "animate", family: "seedance", seconds: 5, startFrame: true })), /first frame is a picture that already exists/);
    assert.match(directorSystem(brief({ mode: "extend", family: "seedance", seconds: 5, startFrame: true })), /continues an existing clip/);
  });

  it("gives the director the request as tagged data, never prices or empty sections", () => {
    const text = directorInput(
      brief({
        brand: { name: "Mama Foods", colours: "green and gold", donts: "No slang", audience: null },
        brandMemory: ["Keep: warm light"],
        product: { name: "Kericho Gold", details: "500 g tin" },
        choices: { style: "flatlay" },
        session: { notes: "Breakfast table, morning light", previous: [{ idea: "tea at breakfast", prompt: "A sunlit breakfast…", outcome: "made" }] },
        revision: { change: "warmer light", previousPrompt: "A sunlit breakfast table" },
      }),
    );
    assert.match(text, /<idea>\na mother pours tea/);
    assert.match(text, /Never: No slang/);
    assert.match(text, /<brand_memory>\n- Keep: warm light/);
    assert.match(text, /Change asked for: warmer light/);
    assert.match(text, /Decided so far: Breakfast table/);
    assert.doesNotMatch(text, /<characters>|<template>|Audience:/, "nothing for what was not picked");
  });

  it("reads the director's JSON, trims long answers at a sentence, and refuses anything else", () => {
    assert.deepEqual(parseDirectorReply('{"prompt": "A sunlit table.", "sessionNotes": "Morning light"}', 100), { prompt: "A sunlit table.", story: null, sessionNotes: "Morning light", script: null });
    assert.deepEqual(parseDirectorReply('```json\n{"prompt": "A sunlit table."}\n```', 100), { prompt: "A sunlit table.", story: null, sessionNotes: null, script: null });
    const long = `${"Sentence one is here. ".repeat(10)}And a tail that runs on`;
    const cut = parseDirectorReply(JSON.stringify({ prompt: long }), 120)!;
    assert.ok(cut.prompt.length <= 120 && cut.prompt.endsWith("."), cut.prompt);
    assert.equal(parseDirectorReply("[fixtures] not json", 100), null);
    assert.equal(parseDirectorReply('{"text": "wrong key"}', 100), null);
    assert.equal(parseDirectorReply('{"prompt": ""}', 100), null);
  });
});

describe("languages, the African models and scripts", () => {
  const script = {
    title: "Ondokea meter sharing",
    scenes: [
      { start: 0, end: 6, visual: "A frustrated landlord in his office", dialogue: [{ speaker: "Tenant", line: "Lakini landlord, mbona bill ya stima iko juu hivi?" }], voiceover: null, sfx: "phone pings", onScreenText: [] },
      { start: 6, end: 12, visual: "A technician installs the prepaid meter", dialogue: [], voiceover: "Ondokea meter sharing na Tari Prepaid Meter!", sfx: null, onScreenText: ["TARI PREPAID METER"] },
    ],
    tagline: "Kila unit, meter yake.",
  };

  it("tells the director the language to deliver, keeping the app in English", () => {
    const sw = directorSystem(brief({ choices: { language: "sw-en" } }));
    assert.match(sw, /mix of Kiswahili and English/);
    assert.match(sw, /Write the prompt itself in English/);
    assert.match(directorSystem(brief()), /English as Kenyans speak it/, "a sensible default");
    assert.equal(studioChoicesSchema.safeParse({ language: "zh" }).success, true);
    assert.equal(studioChoicesSchema.safeParse({ language: "de" }).success, false);
    assert.match(choicePhrases({ language: "fr" }, "VIDEO").join(" "), /in French/);
  });

  it("tunes AK1 and AK2 for Africa, each with its own style", () => {
    const ak1 = directorSystem(brief({ mode: "video", family: "wan", seconds: 10, aspectRatio: "9:16", modelKey: "ak1" }));
    const ak2 = directorSystem(brief({ mode: "video", family: "wan", seconds: 10, aspectRatio: "9:16", modelKey: "ak2" }));
    assert.match(ak1, /AK1 \(African Kontent 1\), an AI video model tuned for Africa\./);
    assert.doesNotMatch(ak1, /\bWan\b/, "the engine behind AK1 is for platform admins only");
    assert.match(ak1, /AFRICAN CONTEXT/);
    assert.match(ak1, /documentary realism/);
    assert.match(ak2, /Afro-cinematic/);
    assert.doesNotMatch(directorSystem(brief({ mode: "video", family: "seedance", seconds: 10 })), /AFRICAN CONTEXT/, "other models keep the lighter default");
  });

  it("asks for readable words and natural hands, and sets a picture's purpose", () => {
    const sys = directorSystem(brief());
    assert.match(sys, /five fingers/);
    assert.match(sys, /spelled correctly, in large, bold, high-contrast lettering/);
    assert.match(directorSystem(brief({ purpose: "character" })), /character's reference picture/);
    assert.match(directorSystem(brief({ attachments: { images: 2, videos: 0, audios: 0 } })), /attached reference files/);
  });

  it("has the director write a script for videos, or follow the person's", () => {
    const fresh = directorSystem(brief({ mode: "video", family: "seedance", seconds: 30 }));
    assert.match(fresh, /first write a short script for exactly 30 seconds: three to five scenes/);
    assert.match(fresh, /"script":/);
    const given = directorSystem(brief({ mode: "video", family: "seedance", seconds: 12, script }));
    assert.match(given, /Use it exactly as written/);
    assert.doesNotMatch(given, /"script":/, "no new script when one was approved");
    assert.match(directorInput(brief({ mode: "video", family: "seedance", seconds: 12, script })), /<script>\nOndokea meter sharing/);
    assert.doesNotMatch(directorSystem(brief()), /SCRIPT:/, "pictures have no script");
  });

  it("never offers the model's name as something to say or show", () => {
    // A real script once named the brand "Seedance" because the brief said "make ... with Seedance".
    assert.doesNotMatch(directorInput(brief({ mode: "video", family: "seedance", seconds: 20 })), /Seedance/);
    assert.match(directorSystem(brief({ mode: "video", family: "seedance", seconds: 20 })), /Never name the AI model/);
    assert.match(scriptWriterSystem({ seconds: 20, choices: null, modelKey: null }), /Never name the AI model/);
  });

  it("reads, trims and formats scripts", () => {
    const reply = JSON.stringify({ prompt: "A landlord in Nairobi.", sessionNotes: "", script: { ...script, scenes: [...script.scenes, { start: 12, end: 20, visual: "too long", dialogue: [], onScreenText: [] }] } });
    const parsed = parseDirectorReply(reply, 1700, 15)!;
    assert.equal(parsed.script?.scenes.length, 3);
    assert.equal(parsed.script?.scenes[2]!.end, 15, "a scene past the length is cut to it");
    assert.equal(parseDirectorReply(JSON.stringify({ prompt: "x y z", script: { scenes: [] } }), 100)!.script, null, "a broken script is dropped, the prompt kept");
    assert.deepEqual(parseScriptReply(JSON.stringify({ script }), 12)?.tagline, "Kila unit, meter yake.");
    const text = scriptText(script);
    assert.match(text, /Scene 1 \| 0–6 s/);
    assert.match(text, /Tenant: “Lakini landlord/);
    assert.match(text, /On screen: TARI PREPAID METER/);
    const p = scriptToPrompt(script, "Kiswahili");
    assert.match(p, /^0-6 s: A frustrated landlord in his office\. Tenant says in Kiswahili: "Lakini/);
    assert.match(p, /On-screen text, in very large plain capitals, held still: "TARI PREPAID METER"/);
    assert.equal(scriptSeconds(script), 12);
    const quoted = parseDirectorReply('{"prompt": "She says: \\"Karibu!\\""}', 100)!;
    assert.equal(quoted.prompt, 'She says: "Karibu!"', "a quoted line at the end keeps its quotes");
    assert.match(scriptWriterSystem({ seconds: 30, choices: { language: "sw" } }), /exactly 30 seconds, in four or five scenes/);
  });
});

describe("Studio feedback", () => {
  it("keeps only reasons from the list that match the rating", () => {
    assert.deepEqual(cleanReasons("UP", ["Love the lighting", "Too busy", "Love the lighting", "made up"]), ["Love the lighting"]);
    assert.deepEqual(cleanReasons("DOWN", ["Too busy"]), ["Too busy"]);
    assert.deepEqual(cleanReasons(null, ["Too busy"]), []);
  });

  it("needs something to save", () => {
    assert.equal(feedbackSchema.safeParse({}).success, false);
    assert.equal(feedbackSchema.safeParse({ kept: true }).success, true);
    assert.equal(feedbackSchema.safeParse({ rating: "SIDEWAYS" }).success, false);
  });
});
