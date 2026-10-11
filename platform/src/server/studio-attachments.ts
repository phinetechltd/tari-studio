import "server-only";

import crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { StudioAttachment } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { ATTACHMENT_RULES, attachmentKind, MAX_ATTACHMENTS, mp4DurationSeconds, wavDurationSeconds, type AttachmentKind } from "@/lib/studio-routing";

import type { GenerationProvider } from "./higgsfield";
import { uploadCached } from "./reference-images";
import { bytesForProvider, resolveKey, sniffImage } from "./storage";

/**
 * Files attached to Studio messages: pictures, MP4 clips and WAV audio. They are
 * kept with the project and sent to the model as references (src/lib/studio-routing.ts
 * decides which kind of generation they call for).
 */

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

const EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "video/mp4": ".mp4", "audio/wav": ".wav", "audio/x-wav": ".wav", "audio/wave": ".wav" };

/** Checks the bytes really are what the file claims (never trust the browser's type alone). */
function sniff(kind: AttachmentKind, buf: Uint8Array): string | null {
  if (kind === "IMAGE") return sniffImage(buf)?.mimeType ?? null;
  const tag = (at: number) => String.fromCharCode(...buf.subarray(at, at + 4));
  if (kind === "VIDEO") return buf.length > 12 && tag(4) === "ftyp" ? "video/mp4" : null;
  return buf.length > 12 && tag(0) === "RIFF" && tag(8) === "WAVE" ? "audio/wav" : null;
}

export async function saveAttachment(organizationId: string, threadId: string, userId: string, file: File): Promise<AttachmentView> {
  const thread = await db.studioThread.findFirst({ where: { id: threadId, organizationId }, select: { id: true, archivedAt: true } });
  if (!thread) throw new ApiError(404, "NOT_FOUND", "Project not found.");
  if (thread.archivedAt) throw new ApiError(409, "CONFLICT", "This project is archived. Restore it to keep working.");
  const kind = attachmentKind(file.type);
  if (!kind) throw new ApiError(422, "VALIDATION_FAILED", "Attach a PNG, JPEG or WebP picture, an MP4 clip or a WAV audio file.");
  const rule = ATTACHMENT_RULES[kind];
  if (file.size === 0) throw new ApiError(422, "VALIDATION_FAILED", "That file is empty.");
  if (file.size > rule.maxBytes) throw new ApiError(422, "VALIDATION_FAILED", `A ${rule.label} can be at most ${rule.maxBytes / 1024 / 1024} MB.`);
  const buf = new Uint8Array(await file.arrayBuffer());
  const mimeType = sniff(kind, buf);
  if (!mimeType) throw new ApiError(422, "VALIDATION_FAILED", `That file is not a readable ${rule.label}.`);
  let durationSeconds: number | null = null;
  if (kind !== "IMAGE") {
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
