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

/**
 * A picture or clip the person puts into a scene: their own upload, or something from the library.
 * It plays at `at` seconds into the scene's clip (the clip is split there and carries on after it),
 * or after the clip when `at` is not set; a scene with no clip of its own is made of its inserts.
 */
export const insertSchema = z.object({
  id: z.string().trim().min(1).max(40),
  kind: z.enum(["IMAGE", "VIDEO"]),
  /** An uploaded file (a storage key under the story) or a library result (an asset id) */
  source: z.enum(["upload", "asset"]),
  ref: z.string().trim().min(1).max(300),
  name: z.string().trim().max(120).default(""),
  /** Seconds into the scene's kept clip; null = after the clip */
  at: z.coerce.number().min(0).max(60).nullable().default(null),
  /** A picture's time on screen, or how much of a clip is kept (null = a picture's 3 s, or the whole clip) */
  seconds: z.coerce.number().min(0.5).max(30).nullable().default(null),
});
export type SceneInsert = z.infer<typeof insertSchema>;
export const MAX_INSERTS = 6;
/** How long a picture stays on screen when the person gave no length */
export const DEFAULT_STILL_SECONDS = 3;

/** Per-scene edit: whether it is in the film, how much to cut from each end, and what is put into it. */
export const sceneEditSchema = z.object({
  include: z.boolean().default(true),
  trimStart: z.coerce.number().min(0).max(29).default(0),
  /** Seconds cut from the end of the clip */
  trimEnd: z.coerce.number().min(0).max(29).default(0),
  inserts: z.array(insertSchema).max(MAX_INSERTS).default([]),
});
export type SceneEdit = z.infer<typeof sceneEditSchema>;
export const DEFAULT_EDIT: SceneEdit = { include: true, trimStart: 0, trimEnd: 0, inserts: [] };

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
export function keptRange(duration: number, edit: Pick<SceneEdit, "trimStart" | "trimEnd">): { start: number; length: number } {
  const start = Math.min(edit.trimStart, Math.max(0, duration - MIN_KEPT_SECONDS));
  const end = Math.max(start + MIN_KEPT_SECONDS, duration - edit.trimEnd);
  return { start: round(start), length: round(Math.min(duration, end) - start) };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** One piece of a scene in the film: part of its clip, or something put into it. */
export interface Segment {
  from: "clip" | "insert";
  insertId?: string;
  /** Where in the source file it starts (0 for a picture) */
  start: number;
  length: number;
  /** A picture held on screen */
  still: boolean;
  /** Faded in and out, so an insert blends with what is around it */
  fade: boolean;
}

/**
 * A scene's pieces in play order. The clip's kept part is split at each insert's `at` (measured
 * from the start of what is kept), the insert plays, and the clip carries on from where it was cut.
 * Inserts without `at` follow the clip. A scene with no clip is its inserts, in order. Pieces under
 * a tenth of a second are dropped.
 */
export function sceneSegments(
  clip: { duration: number } | null,
  edit: Pick<SceneEdit, "trimStart" | "trimEnd">,
  inserts: ReadonlyArray<Pick<SceneInsert, "id" | "kind" | "at" | "seconds"> & { duration?: number | null }>,
): Segment[] {
  const pieceOf = (x: (typeof inserts)[number]): Segment => {
    if (x.kind === "IMAGE") return { from: "insert", insertId: x.id, start: 0, length: round(x.seconds ?? DEFAULT_STILL_SECONDS), still: true, fade: true };
    const full = x.duration ?? x.seconds ?? DEFAULT_STILL_SECONDS;
    return { from: "insert", insertId: x.id, start: 0, length: round(Math.min(full, x.seconds ?? full)), still: false, fade: true };
  };
  const out: Segment[] = [];
  if (!clip) {
    for (const x of inserts) out.push(pieceOf(x));
    return out.filter((s) => s.length >= 0.1);
  }
  const kept = keptRange(clip.duration, edit);
  const end = kept.start + kept.length;
  // Inserts with a point first (in time order), then the ones that follow the clip, in the order given.
  const ordered = [...inserts].map((x, i) => ({ x, i })).sort((a, b) => (a.x.at ?? Infinity) - (b.x.at ?? Infinity) || a.i - b.i);
  let cursor = kept.start;
  for (const { x } of ordered) {
    const cut = x.at === null || x.at === undefined ? end : Math.min(end, kept.start + Math.max(0, x.at));
    if (cut - cursor >= 0.1) out.push({ from: "clip", start: round(cursor), length: round(cut - cursor), still: false, fade: false });
    cursor = Math.max(cursor, cut);
    out.push(pieceOf(x));
  }
  if (end - cursor >= 0.1) out.push({ from: "clip", start: round(cursor), length: round(end - cursor), still: false, fade: false });
  return out.filter((s) => s.length >= 0.1);
}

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
  /** A picture, held on screen for `length` with a slow push-in */
  still?: boolean;
  /** Faded in and out (inserts), so it blends with the scene around it */
  fade?: boolean;
  /** Seconds faded in from black at its start, and out to black at its end (scene transitions) */
  fadeIn?: number;
  fadeOut?: number;
}

/** How long each scene transition dips through black, on each side of the join. */
export const TRANSITION_SECONDS = { cut: 0, dissolve: 0.3, "fade to black": 0.8 } as const;
/** The film opens from black and ends on black, like a film. */
export const FILM_EDGE_SECONDS = 0.6;

/**
 * Scene transitions on the joined inputs: each scene's transition (src/lib/screenplay.ts) dips its
 * last part out and the next scene's first part in; the film fades in at the start and out at the end.
 * A fade is never more than a quarter of the part it is on.
 */
export function withTransitions(
  inputs: readonly FilmInput[],
  scenes: ReadonlyArray<{ first: number; last: number; transition: keyof typeof TRANSITION_SECONDS }>,
): FilmInput[] {
  const out = inputs.map((c) => ({ ...c }));
  const cap = (c: FilmInput, d: number) => Math.round(Math.min(d, c.length / 4) * 100) / 100;
  scenes.forEach((sc, i) => {
    const next = scenes[i + 1];
    const d = TRANSITION_SECONDS[sc.transition];
    const last = out[sc.last];
    if (last) last.fadeOut = Math.max(last.fadeOut ?? 0, cap(last, next ? d : FILM_EDGE_SECONDS));
    const first = next ? out[next.first] : undefined;
    if (first) first.fadeIn = Math.max(first.fadeIn ?? 0, cap(first, d));
  });
  const opening = scenes[0] ? out[scenes[0].first] : undefined;
  if (opening) opening.fadeIn = Math.max(opening.fadeIn ?? 0, cap(opening, FILM_EDGE_SECONDS));
  for (const c of out) {
    if (!c.fadeIn) delete c.fadeIn;
    if (!c.fadeOut) delete c.fadeOut;
  }
  return out;
}

/** The fade on an insert's edges, never more than a quarter of its length. */
export const FADE_SECONDS = 0.35;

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
    // A picture is looped for its time on screen; a clip is cut to its kept part.
    if (c.still) args.push("-loop", "1", "-framerate", "30", "-t", String(c.length), "-i", c.path);
    else args.push("-ss", String(c.start), "-t", String(c.length), "-i", c.path);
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
  inputs.forEach((c, i) => {
    const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
    // A picture gets a slow push-in (about 6% over its time) so it moves like the footage around it.
    const frames = Math.max(1, Math.round(c.length * 30));
    const motion = c.still ? `,scale=${W * 2}:${H * 2},zoompan=z='1+0.06*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30` : "";
    const d = Math.min(FADE_SECONDS, c.length / 4);
    const fin = Math.max(c.fade ? d : 0, c.fadeIn ?? 0);
    const fout = Math.max(c.fade ? d : 0, c.fadeOut ?? 0);
    const fade = `${fin ? `,fade=t=in:st=0:d=${fin}` : ""}${fout ? `,fade=t=out:st=${Math.max(0, c.length - fout)}:d=${fout}` : ""}`;
    parts.push(`[${i}:v]${fit}${motion},fps=30,format=yuv420p${fade},trim=duration=${c.length},setpts=PTS-STARTPTS[v${i}]`);
    const afade = c.hasAudio ? `${fin ? `,afade=t=in:st=0:d=${fin}` : ""}${fout ? `,afade=t=out:st=${Math.max(0, c.length - fout)}:d=${fout}` : ""}` : "";
    parts.push(`[${audioIndex[i]}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${afade},atrim=duration=${c.length},asetpts=PTS-STARTPTS[a${i}]`);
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
