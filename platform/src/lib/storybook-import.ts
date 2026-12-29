import { z } from "zod";

import { bookSchema, GENRES, PICTURE_STYLES, type PictureStyle, type StoryBook } from "./narrative";

/**
 * Storybook PDF import: a storybook someone already has (a realistic storyboard, a comic, a picture book)
 * becomes a story here, with its scenes, its pictures and its cast. The server reads each page's text
 * and pictures (src/server/storybook-import.ts); a model that sees pictures reads the pages and answers
 * with the shape below, naming where on which page each scene and each character is pictured. This file
 * is the pure part: what the model is told, how its answer is checked, and the box arithmetic.
 */

export const IMPORT_MAX_BYTES = 40 * 1024 * 1024;
export const IMPORT_MAX_PAGES = 30;
/** A page view sent to the model: never resized by it (every Claude tier takes 1568 px and 1568 visual tokens). */
export const VIEW_MAX = { width: 768, height: 1024, tokens: 1568 };

/** The size a page of `w` x `h` points is shown at, aspect kept and within VIEW_MAX. */
export function viewSize(w: number, h: number): { width: number; height: number } {
  let scale = Math.min(VIEW_MAX.width / w, VIEW_MAX.height / h);
  for (;;) {
    const width = Math.max(1, Math.floor(w * scale));
    const height = Math.max(1, Math.floor(h * scale));
    if (Math.ceil(width / 28) * Math.ceil(height / 28) <= VIEW_MAX.tokens) return { width, height };
    scale *= 0.95;
  }
}

export type Box = [number, number, number, number];

/**
 * A box the model gave in page-view pixels, as pixels of the full-size page: clamped to the page,
 * corners put in order, and grown by `grow` of its size on each side (a portrait keeps some shoulder room).
 * Null when it is too small to be a picture.
 */
export function boxOnPage(box: readonly number[] | undefined, view: { width: number; height: number }, page: { width: number; height: number }, grow = 0): { left: number; top: number; width: number; height: number } | null {
  if (!box || box.length !== 4 || box.some((n) => !Number.isFinite(n))) return null;
  let [x0, y0, x1, y1] = box as Box;
  if (x1 < x0) [x0, x1] = [x1, x0];
  if (y1 < y0) [y0, y1] = [y1, y0];
  const gx = (x1 - x0) * grow;
  const gy = (y1 - y0) * grow;
  const sx = page.width / view.width;
  const sy = page.height / view.height;
  const left = Math.max(0, Math.floor((x0 - gx) * sx));
  const top = Math.max(0, Math.floor((y0 - gy) * sy));
  const right = Math.min(page.width, Math.ceil((x1 + gx) * sx));
  const bottom = Math.min(page.height, Math.ceil((y1 + gy) * sy));
  const width = right - left;
  const height = bottom - top;
  if (width < 48 || height < 48) return null;
  return { left, top, width, height };
}

const t = (max: number) => z.string().trim().max(max);
const text = (max: number) => z.string().trim().transform((s) => s.slice(0, max)).catch("");

/** Where something is pictured: a page, and either one of its listed pictures or a box on the page view. */
const whereSchema = z
  .object({
    page: z.coerce.number().int().min(1),
    picture: z.coerce.number().int().min(1).optional().catch(undefined),
    box: z.array(z.coerce.number()).length(4).optional().catch(undefined),
  })
  .nullable()
  .optional()
  .catch(null);
export type PictureWhere = z.infer<typeof whereSchema>;

export const importAnswerSchema = z.object({
  title: t(120).min(1),
  logline: text(400),
  premise: text(1200),
  setting: z.object({ place: text(300), time: text(200), world: text(600) }).partial().default({}).catch({}),
  culture: text(200),
  genres: z.array(z.string()).default([]).catch([]),
  pictureStyle: z.enum(PICTURE_STYLES).catch("film"),
  look: text(400),
  tagline: text(160),
  characters: z
    .array(z.object({ name: t(60).min(1), role: text(120), look: text(500), voice: text(300), portrait: whereSchema }))
    .min(1)
    .max(8),
  scenes: z
    .array(
      z.object({
        title: t(120).min(1),
        place: text(120),
        summary: text(600),
        action: text(800),
        narration: text(500),
        dialogue: z.array(z.object({ speaker: t(60).min(1), line: t(400).min(1) })).max(8).default([]).catch([]),
        characters: z.array(t(60)).max(6).default([]).catch([]),
        visual: text(800),
        picture: whereSchema,
      }),
    )
    .min(1)
    .max(20),
});
export type ImportAnswer = z.infer<typeof importAnswerSchema>;

type Size = { width: number; height: number };

/** A box Seed (BytePlus) gave on its 0–1000 grid of a picture, in pixels of that picture as sent. */
export function fromSeedGrid(box: readonly number[], view: Size): number[] {
  return box.map((v, i) => Math.round((v * (i % 2 ? view.height : view.width)) / 1000));
}

/** A whole storybook answer from Seed, with every box moved from its 0–1000 grid to page-view pixels. */
export function importAnswerFromSeedGrid(answer: ImportAnswer, views: ReadonlyArray<Size | null | undefined>): ImportAnswer {
  const fix = (w: PictureWhere): PictureWhere => {
    const view = w?.box ? views[w.page - 1] : null;
    return w && w.box && view ? { ...w, box: fromSeedGrid(w.box, view) } : w;
  };
  return {
    ...answer,
    characters: answer.characters.map((c) => ({ ...c, portrait: fix(c.portrait) })),
    scenes: answer.scenes.map((sc) => ({ ...sc, picture: fix(sc.picture) })),
  };
}

/** The model's answer, or null when it is not one. */
export function parseImportAnswer(raw: string): ImportAnswer | null {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return null;
  try {
    const parsed = importAnswerSchema.safeParse(JSON.parse(match[0]));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const GENRE_KEYS = GENRES.map((g) => g.key);

/** The story's settings from the answer: genre keys known here, a format that fits the scene count. */
export function importSettings(a: ImportAnswer): { genres: string[]; format: string; pictureStyle: PictureStyle; culture: string } {
  const genres = a.genres.filter((g) => GENRE_KEYS.includes(g)).slice(0, 3);
  const n = a.scenes.length;
  return {
    genres: genres.length ? genres : [GENRE_KEYS[0]!],
    format: n > 12 ? "episode" : n > 6 ? "short-film" : "short",
    pictureStyle: a.pictureStyle,
    culture: a.culture || a.setting.place || "Contemporary Kenya",
  };
}

/** The storybook the answer describes, in the shape every other part of Story Studio reads. */
export function importBook(a: ImportAnswer): StoryBook {
  const premise = a.premise.length >= 10 ? a.premise : a.logline.length >= 10 ? a.logline : `${a.title}: ${a.scenes.map((s) => s.title).join(", ")}`.slice(0, 1200);
  return bookSchema.parse({
    title: a.title,
    logline: a.logline,
    premise,
    setting: { place: a.setting.place ?? "", time: a.setting.time ?? "", world: a.setting.world ?? "" },
    characters: a.characters.map((c) => ({ name: c.name, role: c.role, look: c.look, voice: c.voice })),
    scenes: a.scenes.map((s) => ({
      title: s.title,
      place: s.place,
      summary: s.summary,
      characters: s.characters,
      action: s.action,
      dialogue: s.dialogue,
      narration: s.narration || null,
      visual: s.visual || s.summary || s.title,
      seconds: 10,
    })),
    tagline: a.tagline || null,
    blueprint: { look: a.look },
  });
}

export interface PageForModel {
  page: number;
  /** Lines of text on the page, top to bottom, with how far down the page each starts */
  lines: Array<{ top: number; text: string }>;
  /** The pictures placed on the page, as boxes on its view (none for a page of text) */
  pictures: Box[];
  /** The page's view size, when a view is sent */
  view: { width: number; height: number } | null;
}

/**
 * Whether the book can be read from its text layer alone (a storyboard laid out as text and pictures),
 * for when no model that sees pictures is answering. A comic, whose words are drawn into the art, cannot.
 */
export function hasTextLayer(pages: PageForModel[]): boolean {
  const withText = pages.filter((p) => p.lines.some((l) => l.text.length >= 3)).length;
  const chars = pages.reduce((n, p) => n + p.lines.reduce((m, l) => m + l.text.length, 0), 0);
  return pages.length > 0 && chars >= 300 && withText >= Math.ceil(pages.length / 2);
}

/**
 * An answer read from text alone, made safe to use: a box is a guess at a picture the model never saw,
 * so only a picture named by its number on the page is kept, and no portrait is cut.
 */
export function textOnlyAnswer(a: ImportAnswer): ImportAnswer {
  const listed = (w: PictureWhere) => (w && w.picture ? { page: w.page, picture: w.picture } : null);
  return {
    ...a,
    characters: a.characters.map((c) => ({ ...c, portrait: null })),
    scenes: a.scenes.map((sc) => ({ ...sc, picture: listed(sc.picture) })),
  };
}

export function importSystem(opts: { textOnly?: boolean } = {}): string {
  const textOnly = opts.textOnly === true;
  return [
    "You read storybooks for an AI film studio for African storytellers. A person uploaded a storybook PDF (a realistic storyboard, a comic or a picture book) and wants it as a story in the studio: its scenes, its pictures and its cast.",
    textOnly
      ? "You get each page's text (with how far down the page each line is) and the list of pictures placed on each page, numbered from 1, with where on the page each one sits. You do not see the pictures: take every fact from the text, and describe looks and what a picture shows only from what the text says."
      : "You get each page's text (with how far down the page each line is) and a view of every page that has pictures, attached in page order. In a comic the words are drawn into the art: read them from the views.",
    "Take the story as the book tells it. Do not add scenes, characters or events, and do not change names.",
    "SCENES: one per scene, panel group or chapter of the book, in order (at most 20; join the smallest ones if there are more). For each: its title as the book gives it (without numbering such as 'Scene 3 —'), the place in a few words, a one-to-two sentence summary, what happens, any narration or caption text, the spoken lines with who says them, the named characters in it, and 'visual': what the picture shows (people, place, light, camera), in English.",
    textOnly
      ? "PICTURES: for each scene give the listed picture that goes with its text, as {page, picture} (usually the picture on the page where the scene's heading is, nearest below or beside it). Never give a box. Leave picture out when no listed picture belongs to the scene."
      : "PICTURES: for each scene give the one picture that shows it best: {page, picture} when it is one of the page's listed pictures (numbered from 1), else {page, box} with the box [left, top, right, bottom] in pixels of that page's view, around the panel's art only (no caption box, no page margin, as little speech balloon as possible). Leave picture out when the scene is not pictured.",
    textOnly
      ? "CAST: every named character (at most 8), main characters first, with their role, how they look as far as the text says (face, hair, skin, build, clothes) and how they speak. Leave portrait out."
      : "CAST: every named character (at most 8), main characters first, with their role, how they look (face, hair, skin, build, clothes) and how they speak. For each give 'portrait': where their face is seen largest and clearest, ideally a cast page. Prefer {page, box} with the box tight around the head and shoulders, in pixels of that page's view, else {page, picture}. Leave portrait out when they are never seen.",
    `GENRES: up to three of these keys, most fitting first: ${GENRES.map((g) => g.key).join(", ")}.`,
    `pictureStyle: "comic" when the book is drawn (comic, cartoon, illustration), "film" when it is photographic or photoreal. 'look': the book's visual style in one sentence (medium, line, colour, light).`,
    "culture: where and among whom the story lives, in a few words. tagline: the book's own closing line or tagline, if it has one.",
    'Reply with ONLY JSON, no markdown: {"title":string,"logline":string,"premise":string,"setting":{"place":string,"time":string,"world":string},"culture":string,"genres":[string],"pictureStyle":"film"|"comic","look":string,"tagline":string,"characters":[{"name":string,"role":string,"look":string,"voice":string,"portrait":{"page":number,"picture"?:number,"box"?:[number,number,number,number]}}],"scenes":[{"title":string,"place":string,"summary":string,"action":string,"narration":string,"dialogue":[{"speaker":string,"line":string}],"characters":[string],"visual":string,"picture":{"page":number,"picture"?:number,"box"?:[number,number,number,number]}}]}',
  ].join("\n");
}

export function importInput(fileName: string, pages: PageForModel[], opts: { textOnly?: boolean } = {}): string {
  let viewNo = 0;
  const pct = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`;
  const blocks = pages.map((p) => {
    if (opts.textOnly) {
      const h = p.view?.height ?? 1;
      const pics = p.pictures.length ? `Pictures on it: ${p.pictures.map((b, i) => `${i + 1}: from ${pct(b[1], h)} to ${pct(b[3], h)} down`).join("; ")}` : "No pictures.";
      const lines = p.lines.length ? p.lines.map((l) => `  ${Math.round(l.top * 100)}% down: ${l.text}`).join("\n") : "  (no text)";
      return `PAGE ${p.page}\n${pics}\nText:\n${lines}`;
    }
    const head = p.view ? `PAGE ${p.page} (attached view ${++viewNo}, ${p.view.width} x ${p.view.height} pixels)` : `PAGE ${p.page} (text only, no view)`;
    const pics = p.pictures.length ? `Pictures on it: ${p.pictures.map((b, i) => `${i + 1}: [${b.map((n) => Math.round(n)).join(", ")}]`).join("; ")}` : "No separate pictures.";
    const lines = p.lines.length ? p.lines.map((l) => `  ${Math.round(l.top * 100)}% down: ${l.text}`).join("\n") : "  (no text layer)";
    return `${head}\n${pics}\nText:\n${lines}`;
  });
  return [`The storybook "${fileName}", ${pages.length} pages.`, ...blocks, "Read the whole book, then answer with the JSON."].join("\n\n");
}

// ── the cast's faces from the book's own pictures ─────────────────────────

/** A scene picture shown to the face finder: its number, size as sent, and who the scene names. */
export interface FacePicture {
  n: number;
  view: { width: number; height: number };
  scene: string;
  people: readonly string[];
}

/** A character the face finder looks for, with how the book describes them. */
export interface FaceWanted {
  name: string;
  look: string;
  outfit: string;
}

export function castFacesSystem(): string {
  return [
    "You find the characters of an illustrated story in its own pictures, so each can be drawn the same way again.",
    "You are given the story's pictures in order, who each scene names, and the characters to find with how the book describes them.",
    "For each character, pick the one picture where they are seen largest and clearest, and give a box tight around their head and shoulders in pixels of that picture as sent: [left, top, right, bottom].",
    "Tell people apart by what the book says: the clothes each one wears, their age, hair and build, and who the scene names. When a scene names only a few characters, the people in its picture are those characters.",
    "Answer for every character you can match that way. Leave out only someone you cannot tell apart from the others; a wrong face is worse than none.",
    'Answer with one JSON object and nothing else: {"faces":[{"name":"...","picture":1,"box":[0,0,0,0]}]}',
  ].join("\n");
}

export function castFacesInput(pictures: readonly FacePicture[], cast: readonly FaceWanted[]): string {
  const pics = pictures.map((p) => `Picture ${p.n} (${p.view.width}x${p.view.height}), ${p.scene}${p.people.length ? `; the scene names ${p.people.join(", ")}` : ""}`);
  const who = cast.map((c) => `- ${c.name}: ${[c.look, c.outfit && `wears ${c.outfit}`].filter(Boolean).join("; ") || "no description"}`);
  return [`Pictures, in the order attached:`, ...pics, "", "Characters to find:", ...who].join("\n").slice(0, 12000);
}

const faceAnswerSchema = z.object({
  faces: z
    .array(z.object({ name: z.string().trim().min(1).max(80), picture: z.coerce.number().int().min(1), box: z.array(z.coerce.number()).length(4) }).nullable().catch(null))
    .default([])
    .catch([]),
});

/** The face finder's answer: one face per known character (the first given), on a picture that was sent. */
export function parseCastFaces(raw: string, names: readonly string[], pictureCount: number): Array<{ name: string; picture: number; box: Box }> {
  const match = /\{[\s\S]*\}/.exec(raw);
  if (!match) return [];
  let parsed: z.infer<typeof faceAnswerSchema>;
  try {
    const r = faceAnswerSchema.safeParse(JSON.parse(match[0]));
    if (!r.success) return [];
    parsed = r.data;
  } catch {
    return [];
  }
  const known = new Map(names.map((n) => [n.trim().toLowerCase(), n]));
  const out: Array<{ name: string; picture: number; box: Box }> = [];
  for (const f of parsed.faces) {
    if (!f || f.picture > pictureCount) continue;
    const name = known.get(f.name.toLowerCase());
    if (!name || out.some((o) => o.name === name)) continue;
    out.push({ name, picture: f.picture, box: f.box as unknown as Box });
  }
  return out;
}
