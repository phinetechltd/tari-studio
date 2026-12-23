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
}

/** How a picture in each style is described to the model: what it is, and what it must not have. */
export const PICTURE_STYLE_WORDS: Record<PictureStyle, { label: string; what: string; look: string; noText: string }> = {
  film: {
    label: "Film stills",
    what: "A single cinematic still",
    look: "photorealistic, natural skin tones, bright warm light, rich colour",
    noText: "No captions, subtitles or added text; the first frame of the scene's video.",
  },
  comic: {
    label: "Comic panels",
    what: "A single comic-book panel illustration",
    look: "hand-inked graphic-novel art, bold clean outlines, expressive faces, vibrant flat colour with soft shading",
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
export function characterPortraitPrompt(book: Pick<StoryBook, "title" | "setting" | "blueprint">, ch: Pick<StoryCharacter, "name" | "role" | "look">, opts: Pick<ScenePictureOptions, "culture" | "pictureStyle"> = {}): string {
  const words = PICTURE_STYLE_WORDS[opts.pictureStyle ?? "film"];
  const lead = opts.pictureStyle === "comic" ? "A comic-book character portrait" : "A cinematic character portrait";
  return [
    `${lead} of ${sentence(ch.name)}${ch.role ? `, ${sentence(ch.role)}` : ""}, from "${sentence(book.title)}".`,
    ch.look ? `Looks: ${sentence(ch.look)}.` : "",
    "Head and shoulders to mid-chest, facing the viewer, a warm open expression, the whole face clearly visible.",
    [book.setting.place, opts.culture].map(sentence).filter(Boolean).length ? `Background: a soft, bright hint of ${[book.setting.place, opts.culture].map(sentence).filter(Boolean).join(", ")}.` : "",
    `Style: ${[words.look, sentence(book.blueprint.look)].filter(Boolean).join(", ")}.`,
    "No text, logos or lettering.",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 1000);
}
