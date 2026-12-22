import { z } from "zod";

import { ASPECT_RATIOS, MODES, type AspectRatio } from "./generation-models";
import { VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS } from "./pricing";
import { cleanScript, scriptSeconds, scriptText, type VideoScript } from "./prompt-recipes";

/**
 * What the assistant hands the Studio: scripts it wrote or revised, ad concepts, and a
 * ready-to-generate request (kind, words, length, shape, model, what it uses). Pure: the
 * assistant's tools (src/server/assistant-tools.ts) validate with it and the tests cover it.
 *
 * Nothing here spends credits. A request becomes a quote in the Studio only when the person
 * presses Apply on it, and the quote is charged only when they press Generate there.
 */

const text = (max: number) => z.string().trim().max(max);
const id = z.string().trim().min(1).max(40);

// ── concepts ────────────────────────────────────────────────────────────

export const conceptSchema = z.object({
  title: text(100).min(2),
  /** The first seconds: what stops the scroll */
  hook: text(300).min(3),
  /** The idea in a sentence or two */
  idea: text(800).min(10),
  /** What is seen, beat by beat */
  visuals: z.array(text(300).min(3)).min(1).max(6),
  /** What the viewer should do at the end */
  callToAction: text(160).optional().nullable(),
  /** Who it is for */
  audience: text(160).optional().nullable(),
  kind: z.enum(["image", "video"]).default("video"),
  seconds: z.coerce.number().int().min(VIDEO_MIN_SECONDS).max(VIDEO_MAX_SECONDS).optional().nullable(),
  aspectRatio: z.enum(ASPECT_RATIOS).optional().nullable(),
});
export type Concept = z.infer<typeof conceptSchema>;

/** A concept the model wrote, tidied (blank beats dropped), or null when it cannot be used. */
export function cleanConcept(raw: unknown): Concept | null {
  const r = conceptSchema.safeParse(tidyConcept(raw));
  return r.success ? r.data : null;
}

function tidyConcept(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const visuals = Array.isArray(r.visuals) ? r.visuals.filter((v) => typeof v === "string" && v.trim().length >= 3) : typeof r.visuals === "string" ? [r.visuals] : r.visuals;
  return { ...r, visuals, kind: r.kind === "image" ? "image" : "video" };
}

/** A concept as a person reads it. */
export function conceptText(c: Concept): string {
  const shape = [c.kind === "image" ? "Image" : `${c.seconds ?? 15}-second video`, c.aspectRatio].filter(Boolean).join(", ");
  return [
    `${c.title} (${shape})`,
    `Hook: ${c.hook}`,
    `Idea: ${c.idea}`,
    ...c.visuals.map((v, i) => `${i + 1}. ${v}`),
    c.callToAction ? `Ends with: ${c.callToAction}` : null,
    c.audience ? `For: ${c.audience}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The words a concept is generated from. */
export function conceptPrompt(c: Concept): string {
  return [c.hook, c.idea, c.visuals.join(" Then "), c.callToAction ? `End on: ${c.callToAction}` : null]
    .filter(Boolean)
    .map((s) => String(s).replace(/[.\s]+$/, ""))
    .join(". ")
    .concat(".")
    .slice(0, 1500);
}

// ── scripts ─────────────────────────────────────────────────────────────

/** A script the model wrote or revised, checked and fitted to the longest video (or null, with why). */
export function checkScript(raw: unknown, seconds?: number | null): { script: VideoScript; seconds: number } | { error: string } {
  const limit = Math.min(VIDEO_MAX_SECONDS, seconds ?? VIDEO_MAX_SECONDS);
  const script = cleanScript(raw, limit);
  if (!script) return { error: `A script needs 1 to 8 timed scenes (start and end in seconds, within ${limit} s), each with something to see.` };
  return { script, seconds: Math.max(VIDEO_MIN_SECONDS, Math.min(VIDEO_MAX_SECONDS, Math.ceil(scriptSeconds(script)))) };
}

// ── a ready-to-generate request ─────────────────────────────────────────

export const studioRequestSchema = z.object({
  /** image, video, or a video that starts from the product's or a character's picture */
  mode: z.enum(["image", "video", "animate"]).default("video"),
  prompt: text(1500).min(5),
  seconds: z.coerce.number().int().min(VIDEO_MIN_SECONDS).max(VIDEO_MAX_SECONDS).optional().nullable(),
  aspectRatio: z.enum(ASPECT_RATIOS).optional().nullable(),
  /** A catalogue model; the kind's default when not given or not offered */
  modelKey: z.string().trim().max(64).optional().nullable(),
  brandId: id.optional().nullable(),
  productId: id.optional().nullable(),
  characterIds: z.array(id).max(3).optional().default([]),
  templateId: id.optional().nullable(),
  /** "picture": a video starts from the product's or a character's picture; "words": from words only */
  startFrom: z.enum(["picture", "words"]).optional().nullable(),
  /** A script (from write_script): the video follows it scene by scene */
  script: z.unknown().optional(),
  /** A concept (from draft_concept): its words make the prompt when none is given */
  concept: z.unknown().optional(),
});

export interface StudioRequest {
  mode: "image" | "video" | "animate";
  prompt: string;
  seconds: number | null;
  aspectRatio: AspectRatio;
  modelKey: string | null;
  brandId: string | null;
  productId: string | null;
  characterIds: string[];
  templateId: string | null;
  startFrom: "picture" | "words";
  script: VideoScript | null;
}

export const DEFAULT_REQUEST_SECONDS = 10;

/**
 * The request the Studio will quote, from what the model sent: lengths only on videos, a script only on
 * a video (and the video as long as the script), a vertical video and a square picture unless a shape
 * was given. Throws a plain-words Error the model can read and fix.
 */
export function studioRequestFrom(raw: unknown): StudioRequest {
  const a = studioRequestSchema.parse(raw);
  const concept = a.concept === undefined ? null : cleanConcept(a.concept);
  if (a.concept !== undefined && !concept) throw new Error("The concept needs a title, a hook, the idea and at least one visual beat.");
  const mode = a.mode;
  const isVideo = MODES[mode].media === "VIDEO";
  let script: VideoScript | null = null;
  let seconds: number | null = isVideo ? (a.seconds ?? concept?.seconds ?? DEFAULT_REQUEST_SECONDS) : null;
  if (a.script !== undefined && a.script !== null) {
    if (!isVideo) throw new Error("A script makes a video: set mode to video.");
    const checked = checkScript(a.script);
    if ("error" in checked) throw new Error(checked.error);
    script = checked.script;
    seconds = a.seconds ?? checked.seconds;
  }
  return {
    mode,
    prompt: a.prompt,
    seconds,
    aspectRatio: a.aspectRatio ?? concept?.aspectRatio ?? (isVideo ? "9:16" : "1:1"),
    modelKey: a.modelKey || null,
    brandId: a.brandId ?? null,
    productId: a.productId ?? null,
    characterIds: [...new Set(a.characterIds)],
    templateId: a.templateId ?? null,
    startFrom: a.startFrom ?? (mode === "animate" ? "picture" : "words"),
    script,
  };
}

/** What the person is shown before they press Apply. */
export function studioRequestSummary(r: StudioRequest, extra: { credits: number | null; model: string | null; uses: string[] }): string {
  const what =
    r.mode === "image"
      ? `a ${r.aspectRatio} image`
      : `a ${r.seconds}-second ${r.aspectRatio} video${r.script ? ` that follows the script (${r.script.scenes.length} scene${r.script.scenes.length === 1 ? "" : "s"})` : ""}${r.mode === "animate" || r.startFrom === "picture" ? " starting from your picture" : ""}`;
  const lines = [
    `Prepare ${what} in the Studio${extra.model ? ` on ${extra.model}` : ""}${extra.credits !== null ? `, about ${extra.credits} credits` : ""}.`,
    `“${r.prompt.slice(0, 240)}${r.prompt.length > 240 ? "…" : ""}”`,
    extra.uses.length ? `Uses: ${extra.uses.join(", ")}.` : null,
    r.script ? scriptText(r.script).slice(0, 600) : null,
    "Apply puts it in the Studio ready to generate. Nothing is charged until you press Generate there.",
  ];
  return lines.filter(Boolean).join("\n");
}
