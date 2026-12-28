import "server-only";

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Prisma } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { auditAs } from "@/lib/audit";
import { db } from "@/lib/db";
import { captionCues, editOf, ffmpegArgs, withTransitions, frameFor, MAX_INSERTS, sceneEditSchema, sceneSegments, toSrt, toVtt, type CaptionScene, type FilmInput, type SceneEdit, type SceneInsert } from "@/lib/film";
import { formatOf, sceneSchema } from "@/lib/narrative";
import { transitionOf } from "@/lib/screenplay";
import type { Principal } from "@/lib/rbac";
import { orgIdOf } from "@/lib/tenant";

import { enqueue } from "./jobs";
import { notify } from "./notify";
import { ConvertError, toMp4 } from "./media-convert";
import { resolveKey, saveUpload, UploadError } from "./storage";
import { createThread } from "./studio";

/**
 * Film assembly: a story's produced scene clips, trimmed and in order, joined
 * into one MP4 on the server with ffmpeg, with captions written from the
 * script (a sidecar .srt and .vtt, and burned in when asked). The film is
 * saved as a library asset, so it can be downloaded, posted from Social, or
 * reused like any other result. It costs no credits.
 *
 *   requestFilm   (request)  checks every included scene has a finished clip or something put into it, queues story.assemble
 *   runAssemble   (worker)   probes, captions, joins, saves; ASSEMBLING -> READY or FAILED
 */

export interface FilmState {
  status: "ASSEMBLING" | "READY" | "FAILED";
  assetId?: string | null;
  captionsKey?: string | null;
  vttKey?: string | null;
  seconds?: number | null;
  burnCaptions?: boolean;
  error?: string | null;
  builtAt?: string | null;
  requestedAt?: string;
}

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
const ASSEMBLE_TIMEOUT_MS = 15 * 60_000;

export const filmOf = (raw: unknown): FilmState | null => (raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as FilmState) : null);

async function ownedStory(principal: Principal, storyId: string) {
  const s = await db.story.findFirst({ where: { id: storyId, organizationId: orgIdOf(principal), archivedAt: null } });
  if (!s) throw new ApiError(404, "NOT_FOUND", "Story not found.");
  if (s.status !== "READY") throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  return s;
}

/** The scenes that go into the film, each with its finished clip (or why it cannot go in). */
async function filmScenes(storyId: string, organizationId: string) {
  const rows = await db.storyScene.findMany({ where: { storyId }, orderBy: { position: "asc" } });
  const quoteIds = rows.map((r) => r.quoteMessageId).filter((x): x is string => Boolean(x));
  const quotes = quoteIds.length ? await db.studioMessage.findMany({ where: { id: { in: quoteIds }, organizationId }, select: { id: true, assetId: true } }) : [];
  const assetIds = quotes.map((q) => q.assetId).filter((x): x is string => Boolean(x));
  const assets = assetIds.length ? await db.generatedAsset.findMany({ where: { id: { in: assetIds }, organizationId }, select: { id: true, status: true, storageKey: true, mediaType: true } }) : [];
  const assetOfQuote = new Map(quotes.map((q) => [q.id, q.assetId]));
  const byId = new Map(assets.map((a) => [a.id, a]));
  return rows.map((r) => {
    const assetId = r.quoteMessageId ? assetOfQuote.get(r.quoteMessageId) : null;
    const a = assetId ? byId.get(assetId) : undefined;
    return { row: r, scene: sceneSchema.parse(r.data), edit: editOf(r.edit), clip: a && a.status === "READY" && a.mediaType === "VIDEO" && a.storageKey ? a : null };
  });
}

/**
 * Saves one scene's film edit (in the film or not, trims, and where its inserts play). Inserts can be
 * moved, re-timed or removed here, never added or re-pointed: what each one plays comes only from
 * the stored edit (addSceneInsert puts them there after checking the file).
 */
export async function updateSceneEdit(principal: Principal, storyId: string, sceneId: string, raw: unknown) {
  const s = await ownedStory(principal, storyId);
  const row = await db.storyScene.findFirst({ where: { id: sceneId, storyId: s.id }, select: { id: true, edit: true } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "Scene not found.");
  const before = editOf(row.edit);
  const patch = raw && typeof raw === "object" ? { ...(raw as Record<string, unknown>) } : {};
  if (Array.isArray(patch.inserts)) {
    const stored = new Map(before.inserts.map((x) => [x.id, x]));
    patch.inserts = (patch.inserts as Array<Record<string, unknown>>)
      .map((x) => {
        const was = typeof x?.id === "string" ? stored.get(x.id) : undefined;
        return was ? { ...was, at: x.at === undefined ? was.at : x.at, seconds: x.seconds === undefined ? was.seconds : x.seconds } : null;
      })
      .filter(Boolean);
  }
  const edit = sceneEditSchema.parse({ ...before, ...patch });
  await db.storyScene.update({ where: { id: row.id }, data: { edit: edit as unknown as Prisma.InputJsonValue } });
  await db.story.update({ where: { id: s.id }, data: { updatedAt: new Date() } });
  return edit;
}

/** Queues the film. Every scene that is in the film must have a finished video clip. */
export async function requestFilm(principal: Principal, storyId: string, opts: { burnCaptions?: boolean } = {}, request?: Request): Promise<FilmState> {
  const s = await ownedStory(principal, storyId);
  if (filmOf(s.film)?.status === "ASSEMBLING") throw new ApiError(409, "CONFLICT", "The film is being put together right now.");
  const scenes = (await filmScenes(s.id, s.organizationId)).filter((x) => x.edit.include);
  if (scenes.length === 0) throw new ApiError(422, "VALIDATION_FAILED", "Put at least one scene in the film.");
  const missing = scenes.filter((x) => !x.clip && x.edit.inserts.length === 0).map((x) => x.row.position);
  if (missing.length) {
    throw new ApiError(
      422,
      "VALIDATION_FAILED",
      `Make the clip for scene${missing.length > 1 ? "s" : ""} ${missing.join(", ")} first, put a picture or clip of your own into ${missing.length > 1 ? "them" : "it"}, or leave ${missing.length > 1 ? "them" : "it"} out of the film.`,
    );
  }
  const film: FilmState = { ...(filmOf(s.film) ?? {}), status: "ASSEMBLING", burnCaptions: Boolean(opts.burnCaptions), error: null, requestedAt: new Date().toISOString() };
  await db.story.update({ where: { id: s.id }, data: { film: film as unknown as Prisma.InputJsonValue } });
  await enqueue("story.assemble", { storyId: s.id }, { organizationId: s.organizationId, dedupeKey: `story.assemble:${s.id}:${Date.now()}`, maxAttempts: 2 });
  await auditAs(principal, "UPDATE", "Story", s.id, { film: "assemble", burnCaptions: Boolean(opts.burnCaptions) }, request);
  return film;
}

/** Runs a program, resolving with its stdout; rejects with its stderr. */
function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${cmd} took longer than ${Math.round(timeoutMs / 60000)} minutes.`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(`${cmd} exited ${code}: ${err.trim().slice(-600)}`));
    });
  });
}

async function probe(file: string): Promise<{ duration: number; hasAudio: boolean }> {
  const out = await run(FFPROBE, ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file], 60_000);
  const j = JSON.parse(out) as { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
  const duration = Number(j.format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Could not read the length of ${path.basename(file)}.`);
  return { duration, hasAudio: (j.streams ?? []).some((s) => s.codec_type === "audio") };
}

async function setFilm(storyId: string, film: FilmState) {
  await db.story.update({ where: { id: storyId }, data: { film: film as unknown as Prisma.InputJsonValue } });
}

export async function runAssemble(storyId: string, finalAttempt: boolean): Promise<void> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  const state = filmOf(s?.film);
  if (!s || state?.status !== "ASSEMBLING" || s.archivedAt) return;
  const fail = async (error: string) => {
    await setFilm(s.id, { ...state, status: "FAILED", error });
    await notify({ event: "story.film_failed", organizationId: s.organizationId, title: `The film of “${s.title}” could not be made`, body: error, href: `/app/stories/${s.id}` }).catch(() => undefined);
  };

  try {
    await run(FFMPEG, ["-version"], 30_000);
  } catch {
    return fail("Film assembly needs ffmpeg on the server. Ask the platform admin to install it (sudo apt install ffmpeg), then try again.");
  }

  const stampId = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const base = `films/${s.organizationId}/${s.id}/${stampId}`;
  const keys = { mp4: `${base}.mp4`, srt: `${base}.srt`, vtt: `${base}.vtt` };
  const out = resolveKey(keys.mp4);
  try {
    const scenes = (await filmScenes(s.id, s.organizationId)).filter((x) => x.edit.include);
    if (scenes.length === 0 || scenes.some((x) => !x.clip && x.edit.inserts.length === 0)) {
      return fail("A scene in the film no longer has a finished clip or anything put into it. Make it again, or leave it out.");
    }

    const inputs: FilmInput[] = [];
    const captionScenes: CaptionScene[] = [];
    // Where each scene's parts start and end among the inputs, for its transition into the next.
    const joins: Array<{ first: number; last: number; transition: ReturnType<typeof transitionOf> }> = [];
    let at = 0;
    for (const x of scenes) {
      const firstInput = inputs.length;
      const clipFile = x.clip ? resolveKey(x.clip.storageKey!) : null;
      const clip = clipFile ? await probe(clipFile) : null;
      // Each insert's file and length (a picture has none of its own), read from this organisation's files only.
      const inserts = [];
      for (const ins of x.edit.inserts) {
        const file = await insertFile(s.organizationId, s.id, ins);
        if (!file) return fail(`Something put into scene ${x.row.position} is no longer available. Remove it from the scene, then put the film together again.`);
        const p = ins.kind === "VIDEO" ? await probe(file) : null;
        inserts.push({ ...ins, path: file, duration: p?.duration ?? null, hasAudio: p?.hasAudio ?? false });
      }
      const byId = new Map(inserts.map((i) => [i.id, i]));
      let sceneLength = 0;
      for (const seg of sceneSegments(clip ? { duration: clip.duration } : null, x.edit, inserts)) {
        const ins = seg.insertId ? byId.get(seg.insertId) : undefined;
        inputs.push({
          path: ins ? ins.path : clipFile!,
          start: seg.start,
          length: seg.length,
          hasAudio: ins ? ins.hasAudio : (clip?.hasAudio ?? false),
          still: seg.still,
          fade: seg.fade,
        });
        sceneLength += seg.length;
      }
      if (inputs.length > firstInput) joins.push({ first: firstInput, last: inputs.length - 1, transition: transitionOf(x.scene.transition) });
      captionScenes.push({ at, length: sceneLength, narration: x.scene.narration ?? null, dialogue: x.scene.dialogue });
      at += sceneLength;
    }

    await mkdir(path.dirname(out), { recursive: true });
    const cues = captionCues(captionScenes);
    await writeFile(resolveKey(keys.srt), toSrt(cues), "utf8");
    await writeFile(resolveKey(keys.vtt), toVtt(cues), "utf8");

    // The film lands in the story's Studio project (made now if no scene was produced there yet).
    let threadId = s.threadId;
    if (threadId && !(await db.studioThread.findFirst({ where: { id: threadId, organizationId: s.organizationId, archivedAt: null }, select: { id: true } }))) threadId = null;
    if (!threadId) {
      threadId = (await createThread(s.organizationId, s.createdById, `Story: ${s.title}`.slice(0, 120))).id;
      await db.story.update({ where: { id: s.id }, data: { threadId } });
    }

    const frame = frameFor(formatOf(s.format).aspectRatio);
    const burn = Boolean(state.burnCaptions) && cues.length > 0;
    await run(FFMPEG, ffmpegArgs(withTransitions(inputs, joins), frame, out, { captionsPath: burn ? resolveKey(keys.srt) : null }), ASSEMBLE_TIMEOUT_MS);
    const size = (await stat(out)).size;
    const seconds = Math.round(at * 10) / 10;

    const asset = await db.generatedAsset.create({
      data: {
        organizationId: s.organizationId,
        brandId: s.brandId,
        status: "READY",
        mediaType: "VIDEO",
        model: "tari/film-assembly",
        prompt: `Film: ${s.title}`.slice(0, 2000),
        requestId: `film_${s.id}_${stampId}`,
        createdById: s.createdById,
        readyAt: new Date(),
        storageKey: keys.mp4,
        mimeType: "video/mp4",
        fileSizeBytes: size,
        durationSeconds: Math.round(at),
        aspectRatio: formatOf(s.format).aspectRatio,
        threadId,
        tokensCharged: 0,
        metadata: { mode: "film", storyId: s.id, scenes: scenes.map((x) => x.row.position), captionsKey: keys.srt, vttKey: keys.vtt, burnCaptions: burn } as Prisma.InputJsonValue,
      },
    });
    // Shown in the Studio like any result: watch, download, post, or build on it.
    await db.studioMessage.create({ data: { threadId, organizationId: s.organizationId, role: "ASSISTANT", kind: "GENERATION", body: `The film of “${s.title}”: ${scenes.length} scene${scenes.length === 1 ? "" : "s"}, ${Math.round(at)} seconds.`.slice(0, 4000), assetId: asset.id } });
    await db.studioThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
    await setFilm(s.id, { status: "READY", assetId: asset.id, captionsKey: keys.srt, vttKey: keys.vtt, seconds, burnCaptions: burn, error: null, builtAt: new Date().toISOString() });
    await notify({ event: "story.film_ready", organizationId: s.organizationId, title: `The film of “${s.title}” is ready`, body: `${seconds} seconds, ${scenes.length} scenes.`, href: `/app/stories/${s.id}` }).catch(() => undefined);
  } catch (error) {
    await rm(out, { force: true }).catch(() => undefined);
    console.error(`[film] assembly failed for ${s.id}`, error);
    if (!finalAttempt) throw error;
    await fail("The film could not be put together. Try again; if it keeps failing, make the clips again.");
  }
}

// ── pictures and clips put into a scene ──────────────────────────────────

/** Where a story's own uploads are kept; an upload insert may only point inside it. */
const insertsDir = (organizationId: string, storyId: string) => `stories/${organizationId}/${storyId}/inserts/`;

/** The file an insert plays, or null when it is gone or not this organisation's. */
async function insertFile(organizationId: string, storyId: string, ins: SceneInsert): Promise<string | null> {
  if (ins.source === "upload") return ins.ref.startsWith(insertsDir(organizationId, storyId)) ? resolveKey(ins.ref) : null;
  const a = await db.generatedAsset.findFirst({ where: { id: ins.ref, organizationId, status: "READY", archivedAt: null, storageKey: { not: null } }, select: { storageKey: true, mediaType: true } });
  return a && a.mediaType === ins.kind ? resolveKey(a.storageKey!) : null;
}

const MAX_INSERT_CLIP_BYTES = 100 * 1024 * 1024;

/**
 * Puts a picture or clip into a scene: an upload (PNG, JPEG or WebP; MP4, or a phone clip converted
 * to MP4), or a finished result from the library. It plays at `at` seconds into the scene's clip, or
 * after it. Free; the film is joined when the person puts it together.
 */
export async function addSceneInsert(
  principal: Principal,
  storyId: string,
  sceneId: string,
  input: { file?: File | null; assetId?: string | null; at?: number | null; seconds?: number | null },
): Promise<SceneEdit> {
  const s = await ownedStory(principal, storyId);
  const row = await db.storyScene.findFirst({ where: { id: sceneId, storyId: s.id }, select: { id: true, edit: true, position: true } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "Scene not found.");
  const edit = editOf(row.edit);
  if (edit.inserts.length >= MAX_INSERTS) throw new ApiError(422, "VALIDATION_FAILED", `A scene holds at most ${MAX_INSERTS} pictures and clips. Remove one first.`);
  const id = randomBytes(8).toString("hex");
  let insert: SceneInsert;
  if (input.assetId) {
    const a = await db.generatedAsset.findFirst({
      where: { id: input.assetId, organizationId: s.organizationId, status: "READY", archivedAt: null, storageKey: { not: null } },
      select: { id: true, mediaType: true, prompt: true },
    });
    if (!a) throw new ApiError(422, "VALIDATION_FAILED", "Pick a finished picture or video from your library.");
    insert = { id, kind: a.mediaType === "IMAGE" ? "IMAGE" : "VIDEO", source: "asset", ref: a.id, name: a.prompt.slice(0, 80), at: input.at ?? null, seconds: input.seconds ?? null };
  } else if (input.file) {
    const f = input.file;
    const stem = `${insertsDir(s.organizationId, s.id)}${id}`;
    if (f.type.startsWith("image/")) {
      try {
        const saved = await saveUpload(f, stem);
        insert = { id, kind: "IMAGE", source: "upload", ref: saved.key, name: (f.name || "Picture").slice(0, 120), at: input.at ?? null, seconds: input.seconds ?? null };
      } catch (e) {
        if (e instanceof UploadError) throw new ApiError(422, "VALIDATION_FAILED", e.message);
        throw e;
      }
    } else if (f.type.startsWith("video/")) {
      if (f.size === 0) throw new ApiError(422, "VALIDATION_FAILED", "That clip is empty.");
      if (f.size > MAX_INSERT_CLIP_BYTES) throw new ApiError(422, "VALIDATION_FAILED", `A clip can be at most ${MAX_INSERT_CLIP_BYTES / 1024 / 1024} MB.`);
      let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
      const isMp4 = bytes.length > 12 && String.fromCharCode(...bytes.subarray(4, 8)) === "ftyp" && !/^qt/.test(String.fromCharCode(...bytes.subarray(8, 10)));
      if (!isMp4) {
        try {
          bytes = await toMp4(bytes, f.type);
        } catch (e) {
          if (e instanceof ConvertError) throw new ApiError(422, "VALIDATION_FAILED", `${e.message} Save it as an MP4 clip and add it again.`);
          throw e;
        }
      }
      const key = `${stem}.mp4`;
      const full = resolveKey(key);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(`${full}.part`, bytes);
      await rename(`${full}.part`, full);
      try {
        await probe(full);
      } catch {
        await rm(full, { force: true });
        throw new ApiError(422, "VALIDATION_FAILED", "That clip could not be read. Save it again as an MP4 and add it again.");
      }
      insert = { id, kind: "VIDEO", source: "upload", ref: key, name: (f.name || "Clip").slice(0, 120), at: input.at ?? null, seconds: input.seconds ?? null };
    } else {
      throw new ApiError(422, "VALIDATION_FAILED", "Add a picture (PNG, JPEG, WebP) or a clip (MP4, MOV, WebM).");
    }
  } else {
    throw new ApiError(422, "VALIDATION_FAILED", "Choose a file, or a picture or video from your library.");
  }
  const next = sceneEditSchema.parse({ ...edit, inserts: [...edit.inserts, insert] });
  await db.storyScene.update({ where: { id: row.id }, data: { edit: next as unknown as Prisma.InputJsonValue } });
  await db.story.update({ where: { id: s.id }, data: { updatedAt: new Date() } });
  await auditAs(principal, "UPDATE", "Story", s.id, { scene: row.position, insert: { kind: insert.kind, source: insert.source } });
  return next;
}
