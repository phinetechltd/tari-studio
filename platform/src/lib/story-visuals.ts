import type { PictureStyle, StoryBook, StoryCharacter, StoryScene } from "./narrative";

/**
 * A picture for one scene of a story (Story Studio's "Create picture"). Pure: the server
 * (src/server/stories.ts) and the tests use it.
 *
 * The prompt is built from the story's key concepts, so every scene's picture belongs to the
 * same film: who is in it (with how they look), where and when it happens, the mood, the
 * story's visual style, and the scene's own beat and frame. The characters' library pictures
 * go to the model as references (src/server/stories.ts), so faces stay the same scene to scene.
 */

export type ScenePictureBook = Pick<StoryBook, "title" | "setting" | "characters" | "blueprint" | "theme">;

export interface ScenePictureOptions {
  /** The lead genre's label, e.g. "Comedy" */
  genre?: string | null;
  /** Where and among whom the story lives ("Contemporary Kenya") */
  culture?: string | null;
  /** Library characters whose pictures are sent as references, by name */
  referenced?: readonly string[];
  /** Film stills (the default) or comic-book panels */
  pictureStyle?: PictureStyle;
  /** How many style reference pictures go with it (after any character pictures) */
  styleReferences?: number;
}

/** How a picture in each style is described to the model: what it is, and what it must not have. */
export const PICTURE_STYLE_WORDS: Record<PictureStyle, { label: string; what: string; look: string; noText: string }> = {
  film: {
    label: "Film stills",
    what: "A single cinematic still",
    // The realistic edition of "The Curse of the Forgotten City": its stills are the style pictures.
    look: "photorealistic cinematic film still, film-grade colour grading with warm rich tones, soft volumetric light, natural skin tones, detailed textures, shallow depth of field",
    noText: "No captions, subtitles or added text; the first frame of the scene's video.",
  },
  comic: {
    label: "Comic panels",
    what: "A single comic-book panel illustration",
    // The comic edition of "The Curse of the Forgotten City": its panels are the style pictures.
    look: "modern graphic-novel illustration, clean confident black ink outlines, cel shading with soft gradients, warm saturated colour, expressive friendly faces with large clear eyes, detailed lived-in backgrounds",
    noText: "No speech bubbles, captions, panel borders or lettering: the words are added on the page.",
  },
};

const sentence = (s: string | null | undefined) => (s ?? "").trim().replace(/[.\s]+$/, "");

/** The story's characters who appear in the scene, by name (case and spacing ignored), in story order. */
export function sceneCast(book: Pick<StoryBook, "characters">, scene: Pick<StoryScene, "characters">): StoryCharacter[] {
  const names = new Set(scene.characters.map((n) => n.trim().toLowerCase()));
  return book.characters.filter((c) => names.has(c.name.trim().toLowerCase()));
}

/** Library characters (with pictures) that match the scene's cast by name; all of them when the scene names none. */
export function referencedCharacters<T extends { name: string }>(library: readonly T[], scene: Pick<StoryScene, "characters">): T[] {
  if (scene.characters.length === 0) return [...library];
  const names = new Set(scene.characters.map((n) => n.trim().toLowerCase()));
  return library.filter((c) => names.has(c.name.trim().toLowerCase()));
}

/** The words sent to the image model for a scene's picture (under 2,000 characters). */
export function scenePicturePrompt(book: ScenePictureBook, scene: StoryScene, position: number, opts: ScenePictureOptions = {}): string {
  const cast = sceneCast(book, scene);
  const refs = new Set((opts.referenced ?? []).map((n) => n.trim().toLowerCase()));
  const who = cast.length
    ? `Characters: ${cast
        .map((c) => `${c.name}${c.look ? ` (${sentence(c.look)})` : ""}${refs.has(c.name.trim().toLowerCase()) ? ", looking exactly as in their reference picture" : ""}`)
        .join("; ")}.`
    : "";
  const place = [book.setting.place, book.setting.time].map(sentence).filter(Boolean).join(", ");
  const setting = place || book.setting.world ? `Setting: ${[place, sentence(book.setting.world).slice(0, 200)].filter(Boolean).join(". ")}.` : "";
  const mood = [scene.emotion, book.theme && `a story about ${sentence(book.theme)}`].map(sentence).filter(Boolean).join("; ");
  const words = PICTURE_STYLE_WORDS[opts.pictureStyle ?? "film"];
  const style = [book.blueprint.look, opts.genre && `${opts.genre} ${opts.pictureStyle === "comic" ? "story" : "film"}`, opts.culture, words.look].map(sentence).filter(Boolean).join(", ");
  const parts = [
    `${words.what} from scene ${position} of "${sentence(book.title)}"${scene.beat ? ` (${sentence(scene.beat)})` : ""}: ${sentence(scene.visual)}.`,
    scene.action ? `In this moment: ${sentence(scene.action)}.` : "",
    who,
    setting,
    mood ? `Mood: ${mood}.` : "",
    style ? `Style: ${style}.` : "",
    scene.lighting ? `Light: ${sentence(scene.lighting)}.` : "",
    scene.camera ? `Framing: ${sentence(scene.camera)}.` : "",
    styleLine(opts.styleReferences ?? 0, opts.pictureStyle),
    words.noText,
  ];
  let out = "";
  for (const p of parts.filter(Boolean)) {
    const next = out ? `${out} ${p}` : p;
    if (next.length > 1900) break;
    out = next;
  }
  return out;
}

/**
 * A character's portrait for the story's cast (Story → "Bring the cast to life"): head and
 * shoulders, facing the viewer, in the story's picture style, so every scene can be drawn from it
 * and the comic edition's cast page shows it.
 */
export function characterPortraitPrompt(book: Pick<StoryBook, "title" | "setting" | "blueprint">, ch: Pick<StoryCharacter, "name" | "role" | "look">, opts: Pick<ScenePictureOptions, "culture" | "pictureStyle" | "styleReferences"> = {}): string {
  const words = PICTURE_STYLE_WORDS[opts.pictureStyle ?? "film"];
  const kind = opts.pictureStyle === "comic" ? "comic-book" : "photorealistic";
  const place = [book.setting.place, opts.culture].map(sentence).filter(Boolean).join(", ");
  const african = AFRICAN_PLACE.test(`${place} ${book.setting.world ?? ""}`);
  // Only the first clause of the story's look: the rest is about scenes (framing, places), not a face.
  const look = sentence(book.blueprint.look).split(/[;.]/)[0]?.trim() ?? "";
  return [
    `A close head-and-shoulders ${kind} portrait, framed from mid-chest up, of ${sentence(ch.name)}${ch.role ? `, ${sentence(ch.role)}` : ""}, a character in "${sentence(book.title)}".`,
    ch.look ? `Looks: ${sentence(ch.look)} (only what shows from the chest up).` : "",
    african ? `They are a Black African person from ${sentence(book.setting.place) || "the story's place"}, with natural African features and hair, whatever shade of skin the description gives, unless it says they come from elsewhere.` : "",
    "Facing the viewer, a warm open expression, the whole face sharp and clearly visible. Never full length.",
    place ? `Background: a soft, out-of-focus, bright hint of ${place}.` : "",
    `Style: ${[words.look, look].filter(Boolean).join(", ")}.`,
    styleLine(opts.styleReferences ?? 0, opts.pictureStyle),
    "Not an ad: no words anywhere, no lettering, captions, signs, labels, logos, watermarks or printed text on clothes.",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 1000);
}

/** A place in Africa, by name: the cast is drawn as people of that place. */
const AFRICAN_PLACE =
  /\b(africa|african|kenya|nairobi|mombasa|kisumu|nakuru|eldoret|turkana|rift valley|maasai|tanzania|dar es salaam|zanzibar|arusha|uganda|kampala|rwanda|kigali|burundi|ethiopia|addis|somalia|south sudan|nigeria|lagos|abuja|ghana|accra|senegal|dakar|cameroon|congo|kinshasa|zambia|lusaka|zimbabwe|harare|malawi|mozambique|botswana|namibia|south africa|johannesburg|cape town|durban|egypt|cairo|morocco|ivory coast|c[oô]te d.ivoire|sahel|swahili)\b/i;

/**
 * With style pictures attached (the last ones), the model draws in their style: how they are
 * rendered, their colour and light, never their people, places or story.
 */
function styleLine(count: number, style: PictureStyle | undefined): string {
  if (count <= 0) return "";
  const which = count === 1 ? "the last attached picture is a style reference" : `the last ${count} attached pictures are style references`;
  const kind = style === "comic" ? "drawing style (line work, shading, colour palette, faces)" : "photographic look (lighting, colour grading, lens, texture)";
  return `Match exactly the ${kind} of the style references: ${which}. Take only their style, never their people, places, objects or text.`;
}
