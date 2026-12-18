/**
 * The "Made with AI" label every generated video carries (Acceptable Use and
 * Responsible AI Policy, /acceptable-use#labels). Pure: builds the ffmpeg
 * arguments; src/server/ai-label.ts runs them.
 *
 * The label is drawn in the bottom-right corner for the whole clip, sized to the
 * frame, on a soft dark box so it reads on any picture, and the file's metadata
 * records that it was made with AI. Audio is copied as it is.
 */

import { PRODUCT_NAME } from "./brand";

export const AI_LABEL_TEXT = "Made with AI";
export const AI_LABEL_METADATA = `Made with AI (${PRODUCT_NAME}). AI-generated content.`;

/** ffmpeg's filter language needs : , ' \ escaped inside a value. */
function esc(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/,/g, "\\,");
}

export function aiLabelFilter(fontFile: string | null): string {
  const font = fontFile ? `fontfile='${esc(fontFile.replace(/\\/g, "/"))}'` : "font='Sans'";
  return [
    `drawtext=${font}`,
    `text='${esc(AI_LABEL_TEXT)}'`,
    "fontcolor=white@0.92",
    "fontsize=max(14\\,h/26)",
    "box=1",
    "boxcolor=black@0.45",
    "boxborderw=max(6\\,h/90)",
    "x=w-tw-max(12\\,h/36)",
    "y=h-th-max(12\\,h/36)",
  ].join(":");
}

export function aiLabelArgs(input: string, output: string, fontFile: string | null): string[] {
  return [
    "-hide_banner", "-loglevel", "error", "-y",
    "-i", input,
    "-map", "0:v:0", "-map", "0:a?",
    "-vf", aiLabelFilter(fontFile),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p",
    "-c:a", "copy",
    "-metadata", `comment=${AI_LABEL_METADATA}`,
    "-metadata", `description=${AI_LABEL_METADATA}`,
    "-metadata", `encoded_by=${PRODUCT_NAME}`,
    "-movflags", "+faststart",
    output,
  ];
}
