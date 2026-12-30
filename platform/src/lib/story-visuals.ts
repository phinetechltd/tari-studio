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
  /** The story's theme picture goes as the last reference: the scene is drawn to match its look */
  theme?: boolean;
  /** The scene's own picture from the storybook goes as the first reference: it is redrawn, not invented */
  bookPicture?: boolean;
  /** How many style reference pictures go last (the theme picture and portraits; scenes follow the theme) */
  styleReferences?: number;
}

/** What the model is told about the scene's own picture from the storybook, sent as the first reference. */
export const BOOK_PICTURE_WORDS =
  "The first reference picture is this scene as the storybook draws it: keep its people with their faces, hair and clothes, the place and the art style, and redraw it as one clean full-frame picture with no page text, borders or speech bubbles.";

/**
 * Which reference pictures a scene picture sends, in order, when the model takes `room` of them:
 * the scene's own book picture first (the closest match there is), the story's theme picture last
 * (unless it is that same picture), and the cast's faces between. With room for one, the book
 * picture wins, then the theme. `faces` is how many of the faces were kept, in order.
 */
/**
 * The pictures a theme picture or portrait sends when the model takes `room` of them: the cast's
 * faces first, then the style pictures last, always at least one of them when there are any, so
 * the look holds. `faces` and `style` are how many of each were kept.
 */
export function withStyle<T>(faces: readonly T[], style: readonly T[], room: number): { refs: T[]; faces: number; style: number } {
  const left = Math.max(0, Math.floor(room));
  const styleCount = Math.min(style.length, Math.max(style.length && left ? 1 : 0, left - faces.length));
  const faceCount = Math.min(faces.length, left - styleCount);
  return { refs: [...faces.slice(0, faceCount), ...style.slice(0, styleCount)], faces: faceCount, style: styleCount };
}

export function fitReferences<T extends { key: string }>(book: T | null, faces: readonly T[], theme: T | null, room: number): { refs: T[]; book: boolean; faces: number; theme: boolean } {
  const themeRef = theme && (!book || theme.key !== book.key) ? theme : null;
  let left = Math.max(0, Math.floor(room));
  const first = book && left > 0 ? book : null;
  if (first) left--;
  const last = themeRef && left > 0 ? themeRef : null;
  if (last) left--;
  const kept = faces.slice(0, left);
  return { refs: [...(first ? [first] : []), ...kept, ...(last ? [last] : [])], book: Boolean(first), faces: kept.length, theme: Boolean(last) };
}

/** What the model is told about the story's theme picture, sent as the last reference. */
export const THEME_REFERENCE_WORDS =
  "The last reference picture is the story's theme picture: draw this scene in exactly its art style, colour palette, light and finish, with everyone's faces, hair and clothes as they are there. Compose this scene's own moment; do not copy that picture.";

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
  const worn = new Map((scene.wardrobe ?? []).map((w) => [w.name.trim().toLowerCase(), w.outfit]));
  const outfitOf = (c: (typeof cast)[number]) => worn.get(c.name.trim().toLowerCase()) || c.outfit || "";
  const who = cast.length
    ? `Characters: ${cast
        .map(
          (c) =>
            `${c.name}${c.look ? ` (${sentence(c.look)})` : ""}${outfitOf(c) ? `, wearing ${sentence(outfitOf(c))}` : ""}${refs.has(c.name.trim().toLowerCase()) ? (outfitOf(c) ? ", with the face and hair of their reference picture" : ", looking exactly as in their reference picture") : ""}`,
        )
        .join("; ")}.`
    : "";
  const place = [book.setting.place, book.setting.time].map(sentence).filter(Boolean).join(", ");
  const setting = place || book.setting.world ? `Setting: ${[place, sentence(book.setting.world).slice(0, 200)].filter(Boolean).join(". ")}.` : "";
  const mood = [scene.emotion, book.theme && `a story about ${sentence(book.theme)}`].map(sentence).filter(Boolean).join("; ");
  const words = PICTURE_STYLE_WORDS[opts.pictureStyle ?? "film"];
  const style = [book.blueprint.look, opts.genre && `${opts.genre} ${opts.pictureStyle === "comic" ? "story" : "film"}`, opts.culture, words.look].map(sentence).filter(Boolean).join(", ");
  const parts = [
    `${words.what} from scene ${position} of "${sentence(book.title)}"${scene.beat ? ` (${sentence(scene.beat)})` : ""}: ${sentence(scene.visual)}.`,
    // Early, so they are never cut for length: without them the references are read as scenes to copy.
    opts.bookPicture ? BOOK_PICTURE_WORDS : "",
    opts.theme ? THEME_REFERENCE_WORDS : "",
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
 * The story's theme picture: the opening still (or cover panel) that sets the whole story's look.
 * Every scene picture is then drawn from it (THEME_REFERENCE_WORDS), so the scenes share one art
 * style, palette and light, and everyone wears the same clothes throughout.
 */
export function themePicturePrompt(book: ScenePictureBook, opts: Omit<ScenePictureOptions, "theme"> = {}): string {
  const words = PICTURE_STYLE_WORDS[opts.pictureStyle ?? "film"];
  const refs = new Set((opts.referenced ?? []).map((n) => n.trim().toLowerCase()));
  const cast = book.characters.slice(0, 6);
  const who = cast.length
    ? `Everyone together: ${cast
        .map((c) => `${c.name}${c.look ? ` (${sentence(c.look)})` : ""}${c.outfit ? `, wearing ${sentence(c.outfit)}` : ""}${refs.has(c.name.trim().toLowerCase()) ? ", with the face and hair of their reference picture" : ""}`)
        .join("; ")}.`
    : "";
  const place = [book.setting.place, book.setting.time].map(sentence).filter(Boolean).join(", ");
  const setting = place || book.setting.world ? `In ${[place, sentence(book.setting.world).slice(0, 200)].filter(Boolean).join(". ")}.` : "";
  const style = [book.blueprint.look, opts.genre && `${opts.genre} ${opts.pictureStyle === "comic" ? "story" : "film"}`, opts.culture, words.look].map(sentence).filter(Boolean).join(", ");
  const parts = [
    `${words.what} that is the key art of "${sentence(book.title)}" and sets the look of every scene after it.`,
    who,
    setting,
    book.theme ? `It is a story about ${sentence(book.theme)}.` : "",
    "Wide, eye-level framing: everyone seen at full length, faces clear and clothes easy to read, the place around them.",
    style ? `Style: ${style}.` : "",
    styleLine(opts.styleReferences ?? 0, opts.pictureStyle),
    "Light: bright, warm and clear, rich colour.",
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
