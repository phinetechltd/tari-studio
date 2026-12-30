import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sceneSchema } from "./narrative";
import { BOOK_PICTURE_WORDS, characterPortraitPrompt, fitReferences, referencedCharacters, sceneCast, scenePicturePrompt, THEME_REFERENCE_WORDS, themePicturePrompt, withStyle, type ScenePictureBook } from "./story-visuals";

const book: ScenePictureBook = {
  title: "The Last Matatu",
  theme: "keeping a promise",
  setting: { place: "Nairobi CBD", time: "a rainy evening", world: "Matatu culture, neon, music" },
  characters: [
    { name: "Wanjiru", role: "driver", want: "", flaw: "", look: "late 20s, braids, yellow raincoat", voice: "", arc: "" },
    { name: "Otieno", role: "tout", want: "", flaw: "", look: "teen, red cap", voice: "", arc: "" },
    { name: "Baraka", role: "rival", want: "", flaw: "", look: "", voice: "", arc: "" },
  ],
  blueprint: { look: "Warm neon, handheld, shallow focus", music: "", notes: "" },
};

const scene = sceneSchema.parse({
  title: "The last ride",
  beat: "Climax",
  characters: ["wanjiru", " Otieno "],
  action: "Wanjiru waves the last passenger in",
  visual: "A matatu glows under a flickering streetlight as rain falls",
  camera: "Low wide shot, slow push in",
  lighting: "Neon pinks and greens",
  emotion: "Hope against the odds",
  seconds: 8,
});

describe("a picture for a story scene", () => {
  it("finds the scene's cast by name, ignoring case and spaces", () => {
    assert.deepEqual(sceneCast(book, scene).map((c) => c.name), ["Wanjiru", "Otieno"]);
    const lib = [{ name: "Otieno", id: "1" }, { name: "Baraka", id: "2" }];
    assert.deepEqual(referencedCharacters(lib, scene).map((c) => c.id), ["1"]);
    assert.deepEqual(referencedCharacters(lib, { characters: [] }).map((c) => c.id), ["1", "2"], "a scene naming no one may show anyone");
  });

  it("builds the prompt from the cast, setting, mood, style and beat", () => {
    const p = scenePicturePrompt(book, scene, 4, { genre: "Drama", culture: "Contemporary Kenya", referenced: ["Otieno"] });
    assert.match(p, /^A single cinematic still from scene 4 of "The Last Matatu" \(Climax\): A matatu glows/);
    assert.match(p, /In this moment: Wanjiru waves the last passenger in\./);
    assert.match(p, /Characters: Wanjiru \(late 20s, braids, yellow raincoat\); Otieno \(teen, red cap\), looking exactly as in their reference picture\./);
    assert.doesNotMatch(p, /Baraka/, "only who is in the scene");
    assert.match(p, /Setting: Nairobi CBD, a rainy evening\. Matatu culture, neon, music\./);
    assert.match(p, /Mood: Hope against the odds; a story about keeping a promise\./);
    assert.match(p, /Style: Warm neon, handheld, shallow focus, Drama film, Contemporary Kenya, photorealistic cinematic film still, film-grade colour grading with warm rich tones, soft volumetric light, natural skin tones, detailed textures, shallow depth of field\./);
    assert.match(p, /Light: Neon pinks and greens\. Framing: Low wide shot, slow push in\./);
    assert.match(p, /No captions/);
  });

  it("leaves out what the story does not have and stays under the prompt limit", () => {
    const bare = scenePicturePrompt({ ...book, theme: "", setting: { place: "", time: "", world: "" }, blueprint: { look: "", music: "", notes: "" } }, sceneSchema.parse({ title: "x", visual: "A door opens" }), 1);
    assert.equal(bare, 'A single cinematic still from scene 1 of "The Last Matatu": A door opens. Style: photorealistic cinematic film still, film-grade colour grading with warm rich tones, soft volumetric light, natural skin tones, detailed textures, shallow depth of field. No captions, subtitles or added text; the first frame of the scene\'s video.');
    const long = scenePicturePrompt({ ...book, setting: { place: "p".repeat(300), time: "t".repeat(200), world: "w".repeat(600) } }, sceneSchema.parse({ ...scene, visual: "v".repeat(800), action: "a".repeat(800) }), 2);
    assert.ok(long.length <= 1900);
  });

  it("draws comic panels when the story is a comic, with no lettering in the picture", () => {
    const p = scenePicturePrompt(book, sceneSchema.parse({ title: "x", visual: "A door opens" }), 1, { pictureStyle: "comic" });
    assert.ok(p.startsWith("A single comic-book panel illustration from scene 1"));
    assert.match(p, /modern graphic-novel illustration, clean confident black ink outlines/);
    assert.match(p, /No speech bubbles, captions, panel borders or lettering/);
  });

  it("writes a character's portrait: close, in the story's style, a person of the place, with no words", () => {
    const film = characterPortraitPrompt(book, { name: "Wanjiru", role: "School inspector", look: "50s, fair skin, silver-streaked hair in a bun, navy suit, pencil skirt" }, { culture: "Contemporary Kenya" });
    assert.match(film, /^A close head-and-shoulders photorealistic portrait, framed from mid-chest up, of Wanjiru, School inspector, a character in "The Last Matatu"\. Looks: 50s, fair skin, .*\(only what shows from the chest up\)\./);
    assert.match(film, /Black African person from Nairobi CBD, with natural African features and hair, whatever shade of skin/);
    assert.match(film, /Never full length/);
    assert.match(film, /Not an ad: no words anywhere/);
    assert.match(film, /Style: photorealistic cinematic film still, film-grade colour grading with warm rich tones, soft volumetric light, natural skin tones, detailed textures, shallow depth of field, Warm neon, handheld, shallow focus\./);
    // Only the first clause of the story's look reaches a portrait: the rest is about scenes.
    const long = characterPortraitPrompt({ ...book, blueprint: { look: "Warm natural light; vertical framing for mobile; everyday spaces", music: "", notes: "" } }, { name: "A", role: "", look: "" });
    assert.match(long, /shallow depth of field, Warm natural light\./);
    assert.doesNotMatch(long, /vertical framing/);
    const comic = characterPortraitPrompt(book, { name: "Amina", role: "", look: "" }, { pictureStyle: "comic" });
    assert.match(comic, /^A close head-and-shoulders comic-book portrait, framed from mid-chest up, of Amina, a character in/);
    assert.ok(comic.length <= 1000);
    // Elsewhere, no assumption about who the people are.
    const away = characterPortraitPrompt({ ...book, setting: { place: "Oslo", time: "", world: "" } }, { name: "Ola", role: "", look: "" }, { culture: "Norway" });
    assert.doesNotMatch(away, /African/);
  });

  it("draws the theme picture: the whole cast in their clothes, in the place, setting the story's look", () => {
    const dressed = { ...book, characters: book.characters.map((c, i) => (i === 0 ? { ...c, outfit: "yellow raincoat over a kitenge dress" } : c)) };
    const p = themePicturePrompt(dressed, { culture: "Contemporary Kenya", referenced: ["Otieno"] });
    assert.match(p, /key art of "The Last Matatu" and sets the look of every scene/);
    assert.match(p, /Wanjiru \(late 20s, braids, yellow raincoat\), wearing yellow raincoat over a kitenge dress/);
    assert.match(p, /Otieno \(teen, red cap\), with the face and hair of their reference picture/);
    assert.match(p, /Baraka/);
    assert.match(p, /Nairobi CBD/);
    assert.match(p, /full length/);
    assert.ok(p.length <= 1900);
  });

  it("tells a scene picture to match the theme picture, and keeps that line however long the scene is", () => {
    const long = sceneSchema.parse({ ...scene, visual: "a wide street ".repeat(55), action: "she turns ".repeat(40), camera: "slow push ".repeat(20), lighting: "neon ".repeat(40) });
    const p = scenePicturePrompt(book, long, 3, { theme: true });
    assert.ok(p.includes(THEME_REFERENCE_WORDS), "the theme line survives the length limit");
    assert.doesNotMatch(scenePicturePrompt(book, scene, 3), /theme picture/);
  });

  it("redraws a scene from its own book picture first, and keeps that line however long the scene is", () => {
    const long = sceneSchema.parse({ ...scene, visual: "a wide street ".repeat(55), action: "she turns ".repeat(40), camera: "slow push ".repeat(20), lighting: "neon ".repeat(40) });
    const p = scenePicturePrompt(book, long, 3, { bookPicture: true, theme: true });
    assert.ok(p.includes(BOOK_PICTURE_WORDS) && p.includes(THEME_REFERENCE_WORDS), "both reference lines survive the length limit");
    assert.ok(p.indexOf(BOOK_PICTURE_WORDS) < p.indexOf(THEME_REFERENCE_WORDS));
    assert.doesNotMatch(scenePicturePrompt(book, scene, 3, { theme: true }), /as the storybook draws it/);
  });

  it("orders references as book picture, faces, theme, and fits them to what the model takes", () => {
    const own = { key: "own" };
    const theme = { key: "theme" };
    const faces = [{ key: "f1" }, { key: "f2" }, { key: "f3" }];
    const keys = (r: { refs: Array<{ key: string }> }) => r.refs.map((x) => x.key);
    assert.deepEqual(keys(fitReferences(own, faces, theme, 3)), ["own", "f1", "theme"]);
    assert.deepEqual(fitReferences(own, faces, theme, 3), { refs: [own, faces[0], theme], book: true, faces: 1, theme: true });
    assert.deepEqual(keys(fitReferences(own, faces, theme, 10)), ["own", "f1", "f2", "f3", "theme"]);
    assert.deepEqual(keys(fitReferences(own, faces, theme, 1)), ["own"], "with room for one, the book picture wins");
    assert.deepEqual(keys(fitReferences(null, faces, theme, 1)), ["theme"], "then the theme");
    assert.deepEqual(keys(fitReferences(null, faces, null, 2)), ["f1", "f2"]);
    // The theme of a book is its first picture: for that scene it is sent once, as the book picture.
    assert.deepEqual(fitReferences({ key: "same" }, faces, { key: "same" }, 3), { refs: [{ key: "same" }, faces[0], faces[1]], book: true, faces: 2, theme: false });
    assert.deepEqual(fitReferences(own, faces, theme, 0), { refs: [], book: false, faces: 0, theme: false }, "a model drawing from words takes none");
  });

  it("says which attached pictures show the style, and takes only their style", () => {
    const comic = themePicturePrompt(book, { pictureStyle: "comic", styleReferences: 2 });
    assert.match(comic, /Match exactly the drawing style \(line work, shading, colour palette, faces\) of the style references: the last 2 attached pictures are style references\. Take only their style, never their people/);
    const portrait = characterPortraitPrompt(book, { name: "Amina", role: "", look: "" }, { styleReferences: 1 });
    assert.match(portrait, /photographic look \(lighting, colour grading, lens, texture\).*the last attached picture is a style reference/);
    assert.doesNotMatch(themePicturePrompt(book), /style reference/);
    assert.doesNotMatch(scenePicturePrompt(book, sceneSchema.parse({ title: "x", visual: "A door opens" }), 1, { theme: true }), /style reference/, "scenes follow the theme picture");
  });

  it("sends the faces first and always keeps one style picture", () => {
    const faces = ["f1", "f2", "f3"];
    const style = ["s1", "s2"];
    assert.deepEqual(withStyle(faces, style, 3), { refs: ["f1", "f2", "s1"], faces: 2, style: 1 });
    assert.deepEqual(withStyle(faces, style, 10), { refs: ["f1", "f2", "f3", "s1", "s2"], faces: 3, style: 2 });
    assert.deepEqual(withStyle([], style, 1), { refs: ["s1"], faces: 0, style: 1 });
    assert.deepEqual(withStyle(faces, [], 2), { refs: ["f1", "f2"], faces: 2, style: 0 });
    assert.deepEqual(withStyle(faces, style, 0), { refs: [], faces: 0, style: 0 }, "a model drawing from words takes none");
  });
});

