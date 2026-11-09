import "server-only";

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Prisma } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { auditAs } from "@/lib/audit";
import { db } from "@/lib/db";
import { captionCues, editOf, ffmpegArgs, frameFor, keptRange, sceneEditSchema, toSrt, toVtt, type CaptionScene, type FilmInput } from "@/lib/film";
import { formatOf, sceneSchema } from "@/lib/narrative";
import type { Principal } from "@/lib/rbac";
import { orgIdOf } from "@/lib/tenant";

import { enqueue } from "./jobs";
import { notify } from "./notify";
import { resolveKey } from "./storage";

/**
 * Film assembly: a story's produced scene clips, trimmed and in order, joined
 * into one MP4 on the server with ffmpeg, with captions written from the
 * script (a sidecar .srt and .vtt, and burned in when asked). The film is
 * saved as a library asset, so it can be downloaded, posted from Social, or
 * reused like any other result. It costs no credits.
 *
 *   requestFilm   (request)  checks every included scene has a finished clip, queues story.assemble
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

/** Saves one scene's film edit (in the film or not, trims). */
export async function updateSceneEdit(principal: Principal, storyId: string, sceneId: string, raw: unknown) {
  const s = await ownedStory(principal, storyId);
  const row = await db.storyScene.findFirst({ where: { id: sceneId, storyId: s.id }, select: { id: true, edit: true } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "Scene not found.");
  const edit = sceneEditSchema.parse({ ...editOf(row.edit), ...(raw && typeof raw === "object" ? raw : {}) });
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
  const missing = scenes.filter((x) => !x.clip).map((x) => x.row.position);
  if (missing.length) {
    throw new ApiError(422, "VALIDATION_FAILED", `Make the clip for scene${missing.length > 1 ? "s" : ""} ${missing.join(", ")} first, or leave ${missing.length > 1 ? "them" : "it"} out of the film.`);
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
    if (scenes.length === 0 || scenes.some((x) => !x.clip)) return fail("A scene in the film no longer has a finished clip. Make it again, or leave it out.");

    const inputs: FilmInput[] = [];
    const captionScenes: CaptionScene[] = [];
    let at = 0;
    for (const x of scenes) {
      const file = resolveKey(x.clip!.storageKey!);
      const p = await probe(file);
      const kept = keptRange(p.duration, x.edit);
      inputs.push({ path: file, start: kept.start, length: kept.length, hasAudio: p.hasAudio });
      captionScenes.push({ at, length: kept.length, narration: x.scene.narration ?? null, dialogue: x.scene.dialogue });
      at += kept.length;
    }

    await mkdir(path.dirname(out), { recursive: true });
    const cues = captionCues(captionScenes);
    await writeFile(resolveKey(keys.srt), toSrt(cues), "utf8");
    await writeFile(resolveKey(keys.vtt), toVtt(cues), "utf8");

    const frame = frameFor(formatOf(s.format).aspectRatio);
    const burn = Boolean(state.burnCaptions) && cues.length > 0;
    await run(FFMPEG, ffmpegArgs(inputs, frame, out, { captionsPath: burn ? resolveKey(keys.srt) : null }), ASSEMBLE_TIMEOUT_MS);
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
        threadId: s.threadId,
        tokensCharged: 0,
        metadata: { mode: "film", storyId: s.id, scenes: scenes.map((x) => x.row.position), captionsKey: keys.srt, vttKey: keys.vtt, burnCaptions: burn } as Prisma.InputJsonValue,
      },
    });
    await setFilm(s.id, { status: "READY", assetId: asset.id, captionsKey: keys.srt, vttKey: keys.vtt, seconds, burnCaptions: burn, error: null, builtAt: new Date().toISOString() });
    await notify({ event: "story.film_ready", organizationId: s.organizationId, title: `The film of “${s.title}” is ready`, body: `${seconds} seconds, ${scenes.length} scenes.`, href: `/app/stories/${s.id}` }).catch(() => undefined);
  } catch (error) {
    await rm(out, { force: true }).catch(() => undefined);
    console.error(`[film] assembly failed for ${s.id}`, error);
    if (!finalAttempt) throw error;
    await fail("The film could not be put together. Try again; if it keeps failing, make the clips again.");
  }
}
