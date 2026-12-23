import type { StoryBook, StoryScene } from "./narrative";

/**
 * The storybook's editions, laid out before they are drawn (src/server/storybook-editions.ts
 * draws them as PDFs). Pure, so the tests read the same plan the PDF is drawn from.
 *
 *   storyboard  "realistic visual edition": a dark cover with the lead picture, an opening page
 *               (summary and a production / cast / look table), then two scenes to a page, each
 *               "SCENE n — TITLE", its picture and "Place: what happens"
 *   comic       "comic edition": a full-picture cover, a meet-the-cast page of portraits
 *               ("NAME — ROLE"), then chapters as panels with a place caption, speech bubbles
 *               and narration boxes, two to a page, and a closing page with the cast's arcs
 *   script      the screenplay-style book (src/lib/storybook.ts), every detail of every scene
 */

export const EDITIONS = ["storyboard", "comic", "script"] as const;
export type Edition = (typeof EDITIONS)[number];

export const EDITION_LABELS: Record<Edition, { label: string; short: string; about: string }> = {
  storyboard: { label: "Realistic visual edition", short: "Storyboard", about: "Two scenes to a page, each with its picture, place and moment." },
  comic: { label: "Comic edition", short: "Comic", about: "Chapters as panels with captions and speech bubbles, and a page for the cast." },
  script: { label: "Script", short: "Script", about: "Every scene in full: action, lines, camera, light and sound." },
};

export interface EditionScene extends Pick<StoryScene, "title" | "summary" | "action" | "dialogue" | "narration" | "visual"> {
  position: number;
  place?: string | null;
  /** The scene's finished picture (a storage key the exporter reads) */
  pictureKey?: string | null;
}

export interface EditionCastMember {
  name: string;
  role: string;
  arc: string;
  /** The library character's portrait, when it has one */
  pictureKey?: string | null;
}

export interface EditionInput {
  title: string;
  book: Pick<StoryBook, "title" | "logline" | "premise" | "setting" | "characters" | "tagline" | "blueprint" | "resolution">;
  scenes: readonly EditionScene[];
  cast: readonly EditionCastMember[];
  brandName?: string | null;
  /** Who made it, when there is no brand (the product's name) */
  maker: string;
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const stop = (s: string) => clean(s).replace(/[.\s]+$/, "");

/** At most `max` characters, cut at a word, with an ellipsis when cut. */
export function clip(text: string, max: number): string {
  const t = clean(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:.\s]+$/, "")}…`;
}

/** Where a scene happens, for its caption: the scene's own place, else the story's, in a few words. */
export function sceneLabel(scene: Pick<EditionScene, "place">, book: Pick<StoryBook, "setting">): string {
  const own = stop(scene.place ?? "");
  if (own) return clip(own, 48);
  const story = stop(book.setting.place).split(/[,;(]/)[0] ?? "";
  return clip(story, 48);
}

/** The first clause of the story's look ("Golden horizon cinema"), short enough for a table cell. */
export function lookLabel(look: string): string {
  const first = stop(look).split(/[.;]/)[0] ?? "";
  return clip(first, 60);
}

const heading = (kind: string, n: number, title: string) => `${kind} ${n} — ${clean(title).toUpperCase()}`;

// ── storyboard ──────────────────────────────────────────────────────────

export interface StoryboardPlan {
  cover: { kicker: string; title: string; pictureKey: string | null; tagline: string | null };
  opening: { title: string; summary: string; table: Array<[string, string]> };
  scenes: Array<{ heading: string; pictureKey: string | null; label: string; text: string }>;
  footer: string;
}

export function storyboardEdition(input: EditionInput): StoryboardPlan {
  const b = input.book;
  const title = clean(b.title) || clean(input.title);
  const by = clean(input.brandName) || input.maker;
  const lead = input.scenes.find((s) => s.pictureKey)?.pictureKey ?? null;
  const summary = clean(b.logline) || clip(b.premise, 420);
  return {
    cover: { kicker: `REALISTIC VISUAL EDITION • ${by.toUpperCase()}`, title, pictureKey: lead, tagline: clean(b.tagline) || null },
    opening: {
      title,
      summary,
      table: [
        ["Production", by],
        ["Core characters", clip(b.characters.map((c) => clean(c.name)).join(", "), 120)],
        ["Visual style", lookLabel(b.blueprint.look) || "Bright, warm and colourful"],
      ],
    },
    scenes: input.scenes.map((s) => ({
      heading: heading("SCENE", s.position, s.title),
      pictureKey: s.pictureKey ?? null,
      label: sceneLabel(s, b),
      text: clip(clean(s.summary) || clean(s.action) || clean(s.visual), 300),
    })),
    footer: `${title} • Realistic visual edition`,
  };
}

// ── comic ───────────────────────────────────────────────────────────────

export interface ComicPanel {
  heading: string;
  pictureKey: string | null;
  /** The place, in capitals, for the caption box at the panel's top */
  caption: string | null;
  /** Up to three short lines, in speaking order */
  bubbles: Array<{ speaker: string; text: string }>;
  /** The narrator's words, for the box at the panel's foot */
  narration: string | null;
  /** What happens, when there is no picture to show it */
  fallback: string;
}

export interface ComicPlan {
  cover: { kicker: string; title: string; pictureKey: string | null };
  cast: Array<{ label: string; pictureKey: string | null; line: string }>;
  chapters: ComicPanel[];
  ending: { heading: string; text: string; tagline: string | null; by: string };
  footer: string;
}

export const MAX_BUBBLES = 3;
export const BUBBLE_CHARS = 110;

export function comicEdition(input: EditionInput): ComicPlan {
  const b = input.book;
  const title = clean(b.title) || clean(input.title);
  const by = clean(input.brandName) || input.maker;
  const lead = input.scenes.find((s) => s.pictureKey)?.pictureKey ?? null;
  const portraits = new Map(input.cast.map((c) => [clean(c.name).toLowerCase(), c]));
  let lastCaption = "";
  return {
    cover: { kicker: `${by.toUpperCase()} PRESENTS`, title: title.toUpperCase(), pictureKey: lead },
    cast: b.characters.map((c) => {
      const m = portraits.get(clean(c.name).toLowerCase());
      return {
        label: `${clean(c.name).toUpperCase()}${clean(c.role) ? ` — ${clip(c.role, 28).toUpperCase()}` : ""}`,
        pictureKey: m?.pictureKey ?? null,
        line: clip(clean(c.arc) || clean(c.want) || clean(c.look), 120),
      };
    }),
    chapters: input.scenes.map((s) => {
      // A caption only where the place changes, as a comic would.
      const place = sceneLabel(s, b).toUpperCase();
      const caption = place && place !== lastCaption ? `${place}.` : null;
      if (place) lastCaption = place;
      return {
        heading: heading("CHAPTER", s.position, s.title),
        pictureKey: s.pictureKey ?? null,
        caption,
        bubbles: s.dialogue.slice(0, MAX_BUBBLES).map((d) => ({ speaker: clean(d.speaker), text: clip(d.line, BUBBLE_CHARS) })),
        narration: clean(s.narration) ? clip(s.narration ?? "", 180) : null,
        fallback: clip(clean(s.visual) || clean(s.summary), 360),
      };
    }),
    ending: { heading: "THE STORY CONTINUES", text: clip(clean(b.resolution) || clean(b.logline), 420), tagline: clean(b.tagline) || null, by },
    footer: `${title} • Comic edition`,
  };
}
