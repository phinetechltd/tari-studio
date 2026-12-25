import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { withTransitions, type FilmInput } from "./film";
import { sceneSchema, sceneToScript } from "./narrative";
import type { StoryCharacter } from "./narrative";
import { applyScreenplay, fitWords, needsScreenplay, parseScreenplay, screenplayInput, screenplaySystem, transitionOf, WORDS_PER_SECOND } from "./screenplay";
import { scenePicturePrompt } from "./story-visuals";

const characters: StoryCharacter[] = [
  { name: "Amara", role: "lead explorer", want: "", flaw: "", look: "young woman, braids", voice: "", arc: "" },
  { name: "Ekaru", role: "guide", want: "", flaw: "", look: "young man, short hair", voice: "calm, low", arc: "" },
  { name: "KITO", role: "robot", want: "", flaw: "", look: "small rover robot", voice: "", arc: "" },
];
const scene = (title: string, names: string[], extra: Record<string, unknown> = {}) =>
  sceneSchema.parse({ title, visual: `${title} visual`, characters: names, narration: `${title} narration`, ...extra });
const scenes = [scene("The lab", ["Amara", "Ekaru"]), scene("The road", ["Amara", "Ekaru", "KITO"]), scene("The cliff", ["Amara"])];

describe("screenplay", () => {
  it("reads transitions the writer or the person gives", () => {
    assert.equal(transitionOf("cut"), "cut");
    assert.equal(transitionOf("Dissolve to the camp"), "dissolve");
    assert.equal(transitionOf("match cut"), "dissolve");
    assert.equal(transitionOf("Fade to black"), "fade to black");
    assert.equal(transitionOf("next morning"), "fade to black");
    assert.equal(transitionOf(""), "cut");
  });

  it("keeps a scene's words sayable in its clip", () => {
    const long = "one two three four five six seven eight nine ten";
    const out = fitWords({ dialogue: [{ speaker: "A", line: long }, { speaker: "B", line: long }, { speaker: "A", line: long }], narration: long }, 10);
    const words = out.dialogue.reduce((n, d) => n + d.line.split(" ").length, 0) + (out.narration ? out.narration.split(" ").length : 0);
    assert.ok(words <= 10 * WORDS_PER_SECOND, `${words} words`);
    assert.equal(out.narration, null, "the voice-over goes before the lines do");
    assert.ok(out.dialogue.length >= 1);
  });

  it("asks for conversations, wardrobe continuity and the story's language", () => {
    const sys = screenplaySystem("sw");
    assert.match(sys, /Kiswahili/);
    assert.match(sys, /same outfit as in their previous scene/);
    assert.match(sys, /Within a scene nobody's clothes change/);
    const input = screenplayInput({ title: "Forgotten City", characters }, scenes, { culture: "Nairobi" });
    assert.match(input, /1\. The lab/);
    assert.match(input, /The book's narration: The lab narration/);
    assert.match(input, /Nairobi/);
  });

  it("applies lines, transitions and wardrobe that carries from scene to scene", () => {
    const answer = parseScreenplay(
      JSON.stringify({
        characters: [
          { name: "Amara", outfit: "olive field jacket, red scarf", voice: "bright, quick" },
          { name: "ekaru", outfit: "blue shuka over khaki shirt", voice: "deep" },
        ],
        scenes: [
          { scene: 1, seconds: 9, dialogue: [{ speaker: "Amara", line: "Look at this map." }, { speaker: "Stranger", line: "Not in the scene." }], narration: null, wardrobe: [{ name: "Amara", outfit: "olive field jacket, red scarf" }, { name: "Ekaru", outfit: "blue shuka over khaki shirt" }], transition: "dissolve", audio: "lab hum" },
          // Scene 2 lists no wardrobe: everyone wears what they wore before.
          { scene: 2, seconds: 40, dialogue: [{ speaker: "kito", line: "Route found." }], narration: "Two days later.", wardrobe: [], transition: "fade to black", audio: "" },
          { scene: 3, seconds: 8, dialogue: [], narration: null, wardrobe: [{ name: "Amara", outfit: "climbing harness over the jacket", why: "the climb" }], transition: "cut", audio: "wind" },
        ],
      }),
    );
    assert.ok(answer);
    const out = applyScreenplay(characters, scenes, answer);
    assert.equal(out.characters[0]!.outfit, "olive field jacket, red scarf");
    assert.equal(out.characters[1]!.voice, "calm, low", "a voice the story already gives is kept");
    assert.equal(out.characters[0]!.voice, "bright, quick");

    const [a, b, c] = out.scenes;
    assert.deepEqual(a!.dialogue, [{ speaker: "Amara", line: "Look at this map." }], "only people in the scene speak");
    assert.equal(a!.narration, null);
    assert.equal(a!.transition, "dissolve");
    assert.equal(a!.seconds, 9);
    assert.equal(a!.visual, "The lab visual", "what is seen is untouched");
    assert.deepEqual(b!.dialogue, [{ speaker: "KITO", line: "Route found." }], "names are the story's");
    assert.equal(b!.seconds, 15, "a clip is at most 15 seconds here");
    assert.deepEqual(
      b!.wardrobe,
      [
        { name: "Amara", outfit: "olive field jacket, red scarf" },
        { name: "Ekaru", outfit: "blue shuka over khaki shirt" },
      ],
      "clothes carry over; KITO has none",
    );
    assert.equal(b!.transition, "fade to black");
    assert.deepEqual(c!.wardrobe, [{ name: "Amara", outfit: "climbing harness over the jacket" }]);
    assert.equal(c!.audio, "wind");
  });

  it("takes an answer that lists everyone's clothes in every scene, keeping only who is there", () => {
    const everyone = Array.from({ length: 9 }, (_, i) => ({ name: i < 3 ? characters[i]!.name : `Extra ${i}`, outfit: `outfit ${i}`, why: "Not present" }));
    const answer = parseScreenplay(
      JSON.stringify({ characters: [], scenes: scenes.map((_, i) => ({ scene: i + 1, seconds: 10, dialogue: [], narration: null, wardrobe: everyone, transition: "cut", audio: "" })) }),
    );
    assert.ok(answer, "an overfilled wardrobe still reads");
    const out = applyScreenplay(characters, scenes, answer!);
    assert.deepEqual(out.scenes[0]!.wardrobe!.map((w) => w.name), ["Amara", "Ekaru"]);
    assert.deepEqual(out.scenes[2]!.wardrobe!.map((w) => w.name), ["Amara"]);
  });

  it("casts a scene the book named no one in from its speakers, and replaces placeholder voices", () => {
    const placeholder = characters.map((c) => ({ ...c, voice: "Not specified" }));
    const bare = [scene("The hall", [])];
    const answer = parseScreenplay(
      JSON.stringify({
        characters: [{ name: "Amara", outfit: "red dress", voice: "bright, quick" }],
        scenes: [{ scene: 1, seconds: 10, dialogue: [{ speaker: "amara", line: "We made it." }], narration: null, wardrobe: [{ name: "Ekaru", outfit: "blue shirt" }, { name: "KITO", outfit: "chrome", why: "Not present" }], transition: "cut", audio: "" }],
      }),
    )!;
    const out = applyScreenplay(placeholder, bare, answer);
    assert.equal(out.characters[0]!.voice, "bright, quick");
    assert.deepEqual(out.scenes[0]!.characters, ["Amara", "Ekaru"]);
    assert.deepEqual(out.scenes[0]!.wardrobe!.map((w) => w.name), ["Amara", "Ekaru"]);
    assert.equal(out.scenes[0]!.dialogue[0]!.speaker, "Amara");
  });

  it("knows when a story still needs its conversations", () => {
    assert.equal(needsScreenplay(scenes), true);
    assert.equal(needsScreenplay([{ dialogue: [{ speaker: "A", line: "Hi" }] }, { dialogue: [] }]), false);
    assert.equal(needsScreenplay([]), false);
  });

  it("puts the wardrobe and voices into the scene's video script and picture", () => {
    const sc = sceneSchema.parse({
      title: "The road",
      visual: "A dusty road at dawn",
      characters: ["Amara", "Ekaru"],
      dialogue: [{ speaker: "Ekaru", line: "We go north." }],
      wardrobe: [{ name: "Amara", outfit: "olive field jacket, red scarf" }],
    });
    const cast = [
      { name: "Amara", look: "young woman, braids", voice: "bright", outfit: "white dress" },
      { name: "Ekaru", look: "young man", voice: "calm, low", outfit: "blue shuka" },
    ];
    const script = sceneToScript(sc, cast);
    const v = script.scenes[0]!.visual;
    assert.match(v, /Amara \(young woman, braids; wearing olive field jacket, red scarf\)/, "the scene's wardrobe wins over the main outfit");
    assert.match(v, /Ekaru \(young man; wearing blue shuka\)/);
    assert.match(v, /keeps exactly these clothes/);
    assert.match(v, /Voices: Ekaru: calm, low/, "voices of those who speak");
    assert.doesNotMatch(v, /Amara: bright/);
    const pic = scenePicturePrompt({ title: "T", setting: { place: "Turkana", time: "", world: "" }, characters: [{ ...characters[0]!, outfit: "white dress" }, characters[1]!], blueprint: { look: "", music: "", notes: "" }, theme: "" }, sc, 2);
    assert.match(pic, /Amara \(young woman, braids\), wearing olive field jacket, red scarf/);
  });
});

describe("film transitions", () => {
  const part = (length: number): FilmInput => ({ path: "x", start: 0, length, hasAudio: true });
  it("fades the film in and out, dips at dissolves and fades to black, and leaves cuts alone", () => {
    const out = withTransitions(
      [part(8), part(8), part(1), part(8)],
      [
        { first: 0, last: 0, transition: "cut" },
        { first: 1, last: 2, transition: "dissolve" },
        { first: 3, last: 3, transition: "fade to black" },
      ],
    );
    assert.equal(out[0]!.fadeIn, 0.6, "the film opens from black");
    assert.equal(out[0]!.fadeOut, undefined, "a cut has no fade");
    assert.equal(out[1]!.fadeIn, undefined);
    assert.equal(out[2]!.fadeOut, 0.25, "a fade is never more than a quarter of its part");
    assert.equal(out[3]!.fadeIn, 0.3);
    assert.equal(out[3]!.fadeOut, 0.6, "the film ends on black");
  });
});
