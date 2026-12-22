import { MODES, type GenerationMode } from "./generation-models";

/**
 * Files a person attaches in the Studio, and which kind of generation they call
 * for. Pure, shared by the composer (what it accepts) and the server (where the
 * request goes).
 *
 *   picture asked for, pictures attached        → image-edit (a new picture from them)
 *   video asked for, a clip attached            → edit (the clip changed; other files guide it)
 *   video asked for, pictures or audio          → reference (the people, product and look are taken from
 *                                                 them and placed in the scene the words describe)
 *   video asked for, one picture, and the words say to start from it ("animate this", "bring
 *   this photo to life", "use it as the first frame") → animate (the picture is the first frame)
 *   nothing attached                            → what was asked for (words only)
 *
 * Generation services take JPEG, PNG and WebP pictures, MP4 video and WAV audio, with
 * reference clips and audio totalling 30 seconds each. Phone formats are accepted too and
 * converted on upload: a MOV or WebM clip becomes MP4, MP3/M4A/AAC/OGG audio becomes WAV,
 * and audio longer than 30 seconds keeps its first 30 (src/server/media-convert.ts).
 *
 * A PDF is a brief, not a reference: its text is read on upload and the prompt director
 * writes the picture or the video's script from it. It never changes the kind of generation.
 */

export type AttachmentKind = "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";
/** The kinds a model receives as files. */
export type MediaAttachmentKind = Exclude<AttachmentKind, "DOCUMENT">;

export const ATTACHMENT_RULES: Record<AttachmentKind, { types: readonly string[]; maxBytes: number; maxSeconds?: number; label: string }> = {
  IMAGE: { types: ["image/png", "image/jpeg", "image/webp"], maxBytes: 10 * 1024 * 1024, label: "picture" },
  VIDEO: { types: ["video/mp4", "video/quicktime", "video/webm"], maxBytes: 100 * 1024 * 1024, maxSeconds: 30, label: "clip" },
  AUDIO: {
    types: ["audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg"],
    maxBytes: 20 * 1024 * 1024,
    maxSeconds: 30,
    label: "audio file",
  },
  DOCUMENT: { types: ["application/pdf"], maxBytes: 15 * 1024 * 1024, label: "PDF" },
};

/** Attached files per message. */
export const MAX_ATTACHMENTS = 10;

export const ATTACHMENT_ACCEPT = [...ATTACHMENT_RULES.IMAGE.types, ...ATTACHMENT_RULES.VIDEO.types, ".mov", ...ATTACHMENT_RULES.AUDIO.types, ".mp3", ".m4a", ...ATTACHMENT_RULES.DOCUMENT.types].join(",");

export function attachmentKind(mimeType: string): AttachmentKind | null {
  for (const kind of ["IMAGE", "VIDEO", "AUDIO", "DOCUMENT"] as const) if (ATTACHMENT_RULES[kind].types.includes(mimeType)) return kind;
  return null;
}

export interface AttachmentCounts {
  images: number;
  videos: number;
  audios: number;
}

export const countAttachments = (list: ReadonlyArray<{ kind: AttachmentKind }>): AttachmentCounts => ({
  images: list.filter((a) => a.kind === "IMAGE").length,
  videos: list.filter((a) => a.kind === "VIDEO").length,
  audios: list.filter((a) => a.kind === "AUDIO").length,
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Words that ask for the attached picture itself to move, rather than for what is in it to appear
 * in a new scene. Without them a picture is a reference, never the opening frame.
 */
const START_FROM_PICTURE =
  /\b(animate|bring (?:it|this|the (?:photo|picture|image))(?: \w+)? to life|make (?:it|this|the (?:photo|picture|image)) move|first frame|start(?:s|ing)? (?:from|with) (?:this|the|my) (?:photo|picture|image)|this (?:photo|picture|image) moving)\b/i;

export function asksToStartFromPicture(prompt: string | null | undefined): boolean {
  return Boolean(prompt && START_FROM_PICTURE.test(prompt));
}

/** The mode a request runs in once its attachments are counted, and why (shown on the quote). */
export function routeMode(requested: GenerationMode, c: AttachmentCounts, prompt?: string | null): { mode: GenerationMode; reason: string | null } {
  const any = c.images + c.videos + c.audios > 0;
  // Continuing a finished clip, or animating a finished picture, keeps its source.
  if (!any || requested === "extend") return { mode: requested, reason: null };
  if (MODES[requested].media === "IMAGE") {
    if (c.images === 0) return { mode: "image", reason: "Clips and audio cannot make a picture, so they are not used." };
    return { mode: "image-edit", reason: `Made from your ${plural(c.images, "picture")}.` };
  }
  if (c.videos > 0) {
    const extra = c.videos - 1 + c.images + c.audios;
    return { mode: "edit", reason: `Your clip is changed as you describe${extra ? `, guided by ${plural(extra, "more file")}` : ""}.` };
  }
  if (c.images === 1 && c.audios === 0 && asksToStartFromPicture(prompt)) return { mode: "animate", reason: "Your picture is the first frame." };
  return { mode: "reference", reason: `The people, product and look in your ${[c.images ? plural(c.images, "picture") : "", c.audios ? plural(c.audios, "audio file") : ""].filter(Boolean).join(" and ")} are used in the scene you describe.` };
}

/**
 * The attached files a mode sends: pictures for a picture, the first picture to animate,
 * everything for a reference video or an edit (the first clip is the one changed). With a
 * model's limits, only the first files of each kind it takes are kept.
 */
export function filesForMode<T extends { kind: AttachmentKind }>(mode: GenerationMode, list: readonly T[], limits?: AttachmentCounts | null): T[] {
  // A PDF brief goes with every kind of request: the director reads it, the model never receives it.
  const briefs = list.filter((a) => a.kind === "DOCUMENT");
  return [...mediaForMode(mode, list.filter((a) => a.kind !== "DOCUMENT"), limits), ...briefs];
}

function mediaForMode<T extends { kind: AttachmentKind }>(mode: GenerationMode, list: readonly T[], limits?: AttachmentCounts | null): T[] {
  let pool: T[];
  if (mode === "image-edit") pool = list.filter((a) => a.kind === "IMAGE");
  else if (mode === "animate") pool = list.filter((a) => a.kind === "IMAGE").slice(0, 1);
  else if (mode === "reference" || mode === "edit") pool = [...list];
  else pool = [];
  if (!limits || mode === "animate") return pool;
  // The clip being edited is the source, not one of the references.
  const room: Record<AttachmentKind, number> = { IMAGE: limits.images, VIDEO: limits.videos + (mode === "edit" ? 1 : 0), AUDIO: limits.audios, DOCUMENT: 0 };
  return pool.filter((f) => room[f.kind]-- > 0);
}

// ── durations, read from the file itself ────────────────────────────────

/** Seconds of an MP4 (the movie header's duration ÷ timescale), or null when it cannot be read. */
export function mp4DurationSeconds(buf: Uint8Array): number | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = (at: number) => String.fromCharCode(buf[at]!, buf[at + 1]!, buf[at + 2]!, buf[at + 3]!);
  const find = (start: number, end: number, wanted: string): [number, number] | null => {
    let at = start;
    while (at + 8 <= end) {
      let size = view.getUint32(at);
      let header = 8;
      if (size === 1) {
        if (at + 16 > end) return null;
        size = Number(view.getBigUint64(at + 8));
        header = 16;
      } else if (size === 0) size = end - at;
      if (size < header || at + size > end) return null;
      if (type(at + 4) === wanted) return [at + header, at + size];
      at += size;
    }
    return null;
  };
  try {
    const moov = find(0, buf.byteLength, "moov");
    if (!moov) return null;
    const mvhd = find(moov[0], moov[1], "mvhd");
    if (!mvhd) return null;
    const version = buf[mvhd[0]]!;
    const timescale = version === 1 ? view.getUint32(mvhd[0] + 20) : view.getUint32(mvhd[0] + 12);
    const duration = version === 1 ? Number(view.getBigUint64(mvhd[0] + 24)) : view.getUint32(mvhd[0] + 16);
    if (!timescale) return null;
    return Math.round((duration / timescale) * 10) / 10;
  } catch {
    return null;
  }
}

/** Seconds of a PCM WAV (data bytes ÷ byte rate), or null when it cannot be read. */
export function wavDurationSeconds(buf: Uint8Array): number | null {
  if (buf.byteLength < 44) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (at: number) => String.fromCharCode(buf[at]!, buf[at + 1]!, buf[at + 2]!, buf[at + 3]!);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let byteRate = 0;
  let at = 12;
  while (at + 8 <= buf.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") byteRate = view.getUint32(at + 16, true);
    if (id === "data") return byteRate ? Math.round((size / byteRate) * 10) / 10 : null;
    at += 8 + size + (size % 2);
  }
  return null;
}
