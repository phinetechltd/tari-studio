import { z } from "zod";

/**
 * Film assembly, the pure part: how a story's scene clips are trimmed, ordered,
 * captioned and joined into one film. The worker (src/server/film.ts) probes
 * the clips, writes the caption files and runs the command built here.
 *
 * Every clip is scaled into the film's frame (letterboxed, never stretched),
 * set to 30 fps and given stereo audio (silent clips get a silent track), so
 * clips from different models and shapes join cleanly.
 */

/** Per-scene edit: whether it is in the film, and how much to cut from each end. */
export const sceneEditSchema = z.object({
  include: z.boolean().default(true),
  trimStart: z.coerce.number().min(0).max(29).default(0),
  /** Seconds cut from the end of the clip */
  trimEnd: z.coerce.number().min(0).max(29).default(0),
});
export type SceneEdit = z.infer<typeof sceneEditSchema>;
export const DEFAULT_EDIT: SceneEdit = { include: true, trimStart: 0, trimEnd: 0 };

export const editOf = (raw: unknown): SceneEdit => {
  const r = sceneEditSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_EDIT;
};

/** The shortest piece of a clip that may remain after trimming. */
export const MIN_KEPT_SECONDS = 1;

export interface FrameSize {
  width: number;
  height: number;
}

export function frameFor(aspectRatio: string): FrameSize {
  if (aspectRatio === "9:16") return { width: 1080, height: 1920 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  if (aspectRatio === "3:4") return { width: 1080, height: 1440 };
  return { width: 1920, height: 1080 };
}

/** The part of a clip kept after the trims, never less than MIN_KEPT_SECONDS. */
export function keptRange(duration: number, edit: SceneEdit): { start: number; length: number } {
  const start = Math.min(edit.trimStart, Math.max(0, duration - MIN_KEPT_SECONDS));
  const end = Math.max(start + MIN_KEPT_SECONDS, duration - edit.trimEnd);
  return { start: round(start), length: round(Math.min(duration, end) - start) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// ── captions ─────────────────────────────────────────────────────────────

export interface CaptionScene {
  /** Where the scene starts in the film, seconds */
  at: number;
  /** How long it lasts in the film */
  length: number;
  narration?: string | null;
  dialogue: ReadonlyArray<{ speaker: string; line: string }>;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

/**
 * Captions from what is said: within each scene the narration and lines share
 * the scene's time in order, each at least 1.2 seconds, the last ending with
 * the scene. Timing follows the script, not the audio, so it is close rather
 * than frame-exact.
 */
export function captionCues(scenes: readonly CaptionScene[]): Cue[] {
  const cues: Cue[] = [];
  for (const s of scenes) {
    const items = [...(s.narration?.trim() ? [s.narration.trim()] : []), ...s.dialogue.map((d) => d.line.trim()).filter(Boolean)];
    if (items.length === 0 || s.length <= 0) continue;
    const slot = Math.max(1.2, s.length / items.length);
    items.forEach((text, i) => {
      const start = s.at + i * slot;
      if (start >= s.at + s.length) return;
      cues.push({ start: round(start), end: round(Math.min(s.at + s.length, start + slot)), text: wrap(text) });
    });
  }
  return cues;
}

/** Two lines of about 42 characters at most, the usual readable caption width. */
function wrap(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= 42) return flat;
  const mid = flat.lastIndexOf(" ", Math.min(flat.length - 1, Math.ceil(flat.length / 2) + 6));
  return mid > 10 ? `${flat.slice(0, mid)}\n${flat.slice(mid + 1)}` : flat;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function stamp(t: number, sep: "," | "."): string {
  const ms = Math.round(t * 1000);
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: readonly Cue[]): string {
  return cues.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${c.text}\n`).join("\n");
}

export function toVtt(cues: readonly Cue[]): string {
  return `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${c.text}\n`).join("\n")}`;
}

// ── the command ──────────────────────────────────────────────────────────

export interface FilmInput {
  path: string;
  start: number;
  length: number;
  hasAudio: boolean;
}

/** A path inside an ffmpeg filter argument: forward slashes, with ':' and quotes escaped. */
export function filterPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * The ffmpeg arguments that join the clips into one H.264/AAC MP4. Silent
 * clips get a silent stereo track of their kept length so the concat lines up.
 */
export function ffmpegArgs(inputs: readonly FilmInput[], frame: FrameSize, output: string, opts: { captionsPath?: string | null } = {}): string[] {
  if (inputs.length === 0) throw new Error("No clips to join.");
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  const audioIndex: number[] = [];
  let next = 0;
  for (const c of inputs) {
    args.push("-ss", String(c.start), "-t", String(c.length), "-i", c.path);
    next++;
  }
  inputs.forEach((c, i) => {
    if (c.hasAudio) audioIndex[i] = i;
    else {
      args.push("-f", "lavfi", "-t", String(c.length), "-i", "anullsrc=r=48000:cl=stereo");
      audioIndex[i] = next++;
    }
  });
  const { width: W, height: H } = frame;
  const parts: string[] = [];
  inputs.forEach((_, i) => {
    parts.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v${i}]`);
    parts.push(`[${audioIndex[i]}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`);
  });
  parts.push(`${inputs.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${inputs.length}:v=1:a=1[vj][aj]`);
  let video = "[vj]";
  if (opts.captionsPath) {
    // Sizes are in libass's 384x288 script space, scaled to the frame: tall frames get a smaller size.
    const style = H > W ? "FontSize=11,MarginV=40" : "FontSize=18,MarginV=22";
    parts.push(`[vj]subtitles='${filterPath(opts.captionsPath)}':force_style='${style},Outline=1.5,Shadow=0,BorderStyle=1'[vc]`);
    video = "[vc]";
  }
  args.push("-filter_complex", parts.join(";"), "-map", video, "-map", "[aj]");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output);
  return args;
}
