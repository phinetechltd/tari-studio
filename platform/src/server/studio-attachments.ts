import "server-only";

import crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { StudioAttachment } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { ATTACHMENT_RULES, attachmentKind, MAX_ATTACHMENTS, mp4DurationSeconds, wavDurationSeconds, type AttachmentKind } from "@/lib/studio-routing";

import type { GenerationProvider } from "./higgsfield";
import { ConvertError, toMp4, toWav } from "./media-convert";
import { uploadCached } from "./reference-images";
import { bytesForProvider, resolveKey, sniffImage } from "./storage";

/**
 * Files attached to Studio messages: pictures, clips, audio and PDF briefs. Media is kept
 * with the project and sent to the model as references (src/lib/studio-routing.ts decides
 * which kind of generation they call for); a PDF's text is kept beside it for the director.
 */

/** The most of a PDF's text the director reads. */
export const BRIEF_MAX_CHARS = 8000;

export interface AttachmentView {
  id: string;
  kind: AttachmentKind;
  name: string;
  mimeType: string;
  bytes: number;
  durationSeconds: number | null;
  url: string;
}

/** What generation keeps about an attached file (in the asset's metadata). */
export interface StoredAttachment {
  key: string;
  mimeType: string;
  kind: AttachmentKind;
  durationSeconds?: number | null;
  /** A picture that shows the style to draw in, not who or what to draw (src/server/story-style-refs.ts) */
  role?: "style";
}

export function attachmentView(a: StudioAttachment): AttachmentView {
  return {
    id: a.id,
    kind: a.kind as AttachmentKind,
    name: a.name,
    mimeType: a.mimeType,
    bytes: a.bytes,
    durationSeconds: a.durationSeconds,
    url: `/api/studio/attachments/${a.id}`,
  };
}

const EXT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/wave": ".wav",
  "application/pdf": ".pdf",
};

/** Checks the bytes really are what the file claims (never trust the browser's type alone). */
function sniff(kind: AttachmentKind, buf: Uint8Array): string | null {
  if (kind === "IMAGE") return sniffImage(buf)?.mimeType ?? null;
  const tag = (at: number) => String.fromCharCode(...buf.subarray(at, at + 4));
  if (kind === "VIDEO") return buf.length > 12 && tag(4) === "ftyp" ? "video/mp4" : null;
  if (kind === "DOCUMENT") return tag(0) === "%PDF" ? "application/pdf" : null;
  return buf.length > 12 && tag(0) === "RIFF" && tag(8) === "WAVE" ? "audio/wav" : null;
}

/** A PDF's text, tidied for the director: whitespace collapsed, at most BRIEF_MAX_CHARS. */
export async function pdfText(buf: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return String(text).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim().slice(0, BRIEF_MAX_CHARS);
}

/** The text read from an attached PDF (kept beside it on upload), or null. */
export async function briefText(key: string): Promise<string | null> {
  try {
    return (await readFile(resolveKey(`${key}.txt`), "utf8")).trim() || null;
  } catch {
    return null;
  }
}

/**
 * Phone formats become MP4 or WAV, and long audio keeps its first 30 seconds. MP4 and WAV
 * that are already right pass through untouched.
 */
async function normalise(kind: AttachmentKind, buf: Uint8Array, declared: string): Promise<Uint8Array> {
  const tag = (at: number) => String.fromCharCode(...buf.subarray(at, at + 4));
  const isWav = buf.length > 12 && tag(0) === "RIFF" && tag(8) === "WAVE";
  const isPlainMp4 = buf.length > 12 && tag(4) === "ftyp" && !/^qt/.test(String.fromCharCode(...buf.subarray(8, 10)));
  try {
    if (kind === "VIDEO" && !isPlainMp4) return await toMp4(buf, declared);
    if (kind === "AUDIO") {
      const seconds = isWav ? wavDurationSeconds(buf) : null;
      if (!isWav || seconds === null || seconds > ATTACHMENT_RULES.AUDIO.maxSeconds!) return await toWav(buf, declared, ATTACHMENT_RULES.AUDIO.maxSeconds!);
    }
  } catch (e) {
    if (e instanceof ConvertError) {
      throw new ApiError(422, "VALIDATION_FAILED", `${e.message} Save it as ${kind === "VIDEO" ? "an MP4 clip" : "a WAV or MP3 file"} and attach it again.`);
    }
    throw e;
  }
  return buf;
}

export async function saveAttachment(organizationId: string, threadId: string, userId: string, file: File): Promise<AttachmentView> {
  const thread = await db.studioThread.findFirst({ where: { id: threadId, organizationId }, select: { id: true, archivedAt: true } });
  if (!thread) throw new ApiError(404, "NOT_FOUND", "Project not found.");
  if (thread.archivedAt) throw new ApiError(409, "CONFLICT", "This project is archived. Restore it to keep working.");
  const kind = attachmentKind(file.type);
  if (!kind) throw new ApiError(422, "VALIDATION_FAILED", "Attach a picture (PNG, JPEG, WebP), a clip (MP4, MOV), audio (MP3, WAV, M4A) or a PDF brief.");
  const rule = ATTACHMENT_RULES[kind];
  if (file.size === 0) throw new ApiError(422, "VALIDATION_FAILED", "That file is empty.");
  if (file.size > rule.maxBytes) throw new ApiError(422, "VALIDATION_FAILED", `A ${rule.label} can be at most ${rule.maxBytes / 1024 / 1024} MB.`);
  const buf = await normalise(kind, new Uint8Array(await file.arrayBuffer()), file.type);
  const mimeType = sniff(kind, buf);
  if (!mimeType) throw new ApiError(422, "VALIDATION_FAILED", `That file is not a readable ${rule.label}.`);
  let durationSeconds: number | null = null;
  let brief: string | null = null;
  if (kind === "DOCUMENT") {
    brief = await pdfText(buf).catch(() => null);
    if (!brief || brief.length < 20) throw new ApiError(422, "VALIDATION_FAILED", "No text could be read from that PDF. Attach one with selectable text (not a scan), or paste the brief into the message.");
  } else if (kind !== "IMAGE") {
    durationSeconds = kind === "VIDEO" ? mp4DurationSeconds(buf) : wavDurationSeconds(buf);
    if (durationSeconds === null) throw new ApiError(422, "VALIDATION_FAILED", `The length of that ${rule.label} could not be read. Save it again as ${kind === "VIDEO" ? "MP4" : "WAV"} and retry.`);
    if (rule.maxSeconds && durationSeconds > rule.maxSeconds) throw new ApiError(422, "VALIDATION_FAILED", `A ${rule.label} can be at most ${rule.maxSeconds} seconds (this one is ${Math.round(durationSeconds)}).`);
  }
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
  const key = `studio/${organizationId}/${threadId}/${id}${EXT[mimeType] ?? ""}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(`${full}.part`, buf);
  await rename(`${full}.part`, full);
  if (brief) await writeFile(`${full}.txt`, brief, "utf8");
  const row = await db.studioAttachment.create({
    data: { organizationId, threadId, createdById: userId, kind, name: (file.name || `${rule.label}${EXT[mimeType] ?? ""}`).slice(0, 120), storageKey: key, mimeType, bytes: buf.length, durationSeconds },
  });
  return attachmentView(row);
}

/** A project's attachments by id, in the order given; anything not in this project is refused. */
export async function attachmentsFor(organizationId: string, threadId: string, ids: string[]): Promise<StudioAttachment[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  if (unique.length > MAX_ATTACHMENTS) throw new ApiError(422, "VALIDATION_FAILED", `Attach at most ${MAX_ATTACHMENTS} files to one message.`);
  const rows = await db.studioAttachment.findMany({ where: { id: { in: unique }, organizationId, threadId } });
  if (rows.length !== unique.length) throw new ApiError(422, "VALIDATION_FAILED", "One of the attached files is no longer available. Attach it again.");
  const clips = rows.filter((r) => r.kind === "VIDEO").reduce((s, r) => s + (r.durationSeconds ?? 0), 0);
  const audio = rows.filter((r) => r.kind === "AUDIO").reduce((s, r) => s + (r.durationSeconds ?? 0), 0);
  if (clips > 30 || audio > 30) throw new ApiError(422, "VALIDATION_FAILED", "Clips and audio can add up to 30 seconds each. Remove one and try again.");
  const byId = new Map(rows.map((r) => [r.id, r]));
  return unique.map((id) => byId.get(id)!);
}

export async function attachmentFile(organizationId: string, id: string): Promise<StudioAttachment> {
  const row = await db.studioAttachment.findFirst({ where: { id, organizationId } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "File not found.");
  return row;
}

export async function removeAttachment(organizationId: string, id: string): Promise<void> {
  const row = await attachmentFile(organizationId, id);
  // The file stays on disk: a quote or a finished generation may still point at it.
  await db.studioAttachment.delete({ where: { id: row.id } });
}

export const storedAttachment = (a: Pick<StudioAttachment, "storageKey" | "mimeType" | "kind" | "durationSeconds">): StoredAttachment => ({
  key: a.storageKey,
  mimeType: a.mimeType,
  kind: a.kind as AttachmentKind,
  durationSeconds: a.durationSeconds,
});

/** Sends attached files to the provider (pictures resized like start pictures) and returns their public URLs by kind. */
export async function providerUrlsFor(files: StoredAttachment[], provider: GenerationProvider): Promise<{ images: string[]; videos: string[]; audios: string[] }> {
  const out = { images: [] as string[], videos: [] as string[], audios: [] as string[] };
  for (const f of files) {
    if (f.kind === "DOCUMENT") continue; // a brief for the director, never sent to the model
    if (f.kind === "IMAGE") {
      const prepared = await bytesForProvider(f.key);
      out.images.push(await uploadCached(prepared.bytes, prepared.mimeType, provider));
    } else {
      const bytes = await readFile(resolveKey(f.key));
      const url = await uploadCached(bytes, f.kind === "VIDEO" ? "video/mp4" : "audio/wav", provider);
      (f.kind === "VIDEO" ? out.videos : out.audios).push(url);
    }
  }
  return out;
}
