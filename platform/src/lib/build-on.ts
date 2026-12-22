import type { GenerationMode } from "./generation-models";

/**
 * "Build on this": a finished picture or clip in the Studio starts a new generation from itself.
 * Pure: shared by the Studio screen, the server and the tests.
 *
 *   picture  → Animate it (a video that starts on it), Change it (the same picture, changed as
 *              described), More like this (a variation that keeps its look)
 *   clip     → Make it longer (continues the clip), Change it (the same clip, changed as described)
 *
 * The new quote keeps the earlier one's words, brand, product, characters and template, so the
 * person only says what is different. Nothing is charged until Generate on that quote.
 */

export type BuildOnAction = "animate" | "change-image" | "variation" | "extend" | "change-video";
export const BUILD_ON_ACTIONS = ["animate", "change-image", "variation", "extend", "change-video"] as const satisfies readonly BuildOnAction[];

export interface BuildOnSpec {
  action: BuildOnAction;
  /** What the earlier result is */
  from: "IMAGE" | "VIDEO";
  /** The kind of generation it becomes */
  mode: GenerationMode;
  label: string;
  /** One line under the label */
  hint: string;
  /** The person says what to change before generating (the quote opens with its words ready to edit) */
  asksForChange: boolean;
}

export const BUILD_ON: Record<BuildOnAction, BuildOnSpec> = {
  animate: { action: "animate", from: "IMAGE", mode: "animate", label: "Animate it", hint: "A video that starts on this picture", asksForChange: false },
  "change-image": { action: "change-image", from: "IMAGE", mode: "image-edit", label: "Change it", hint: "This picture, with the changes you describe", asksForChange: true },
  variation: { action: "variation", from: "IMAGE", mode: "image-edit", label: "More like this", hint: "A new take that keeps its look", asksForChange: false },
  extend: { action: "extend", from: "VIDEO", mode: "extend", label: "Make it longer", hint: "Continues this clip", asksForChange: false },
  "change-video": { action: "change-video", from: "VIDEO", mode: "edit", label: "Change it", hint: "This clip, with the changes you describe", asksForChange: true },
};

export function isBuildOnAction(v: unknown): v is BuildOnAction {
  return typeof v === "string" && (BUILD_ON_ACTIONS as readonly string[]).includes(v);
}

/** What can be built on a finished picture or clip, in the order the menu shows them. */
export function buildOnActions(media: string): BuildOnAction[] {
  return media === "IMAGE" ? ["animate", "change-image", "variation"] : media === "VIDEO" ? ["extend", "change-video"] : [];
}

/** The person's own words for the earlier result, without an earlier "Changes requested" or build-on lead. */
export function baseWords(words: string): string {
  return words
    .replace(/\s*Changes requested:.*$/s, "")
    .replace(/^(Bring this image to life|Continue the scene|A new take on this picture, same subject, look and colours|Change this picture|Change this clip):\s*/i, "")
    .trim();
}

/** The prompt a build-on quote opens with: the earlier words, led by what the new generation does. */
export function buildOnPrompt(action: BuildOnAction, words: string): string {
  const w = baseWords(words);
  const lead: Record<BuildOnAction, string> = {
    animate: "Bring this image to life",
    "change-image": "Change this picture",
    variation: "A new take on this picture, same subject, look and colours",
    extend: "Continue the scene",
    "change-video": "Change this clip",
  };
  return `${lead[action]}: ${w}`.slice(0, 2000);
}

/**
 * Kinds of generation the generation service in use does not make, in the words a person reads.
 * On BytePlus ModelArk only a Seedance 2 video model takes a clip, so extend and video edit need one
 * (src/server/byteplus.ts). Null = available.
 */
export function modeRefusal(provider: string, mode: GenerationMode, opts: { videoModel?: string | null } = {}): string | null {
  if (provider !== "byteplus" || /seedance-2/i.test(opts.videoModel ?? "")) return null;
  if (mode === "extend") return "Making a clip longer is not available right now. Animate a still from it, or make a new video that carries on the story.";
  if (mode === "edit") return "Changing a finished clip is not available right now. Use Improve to make a new version with your changes.";
  return null;
}
