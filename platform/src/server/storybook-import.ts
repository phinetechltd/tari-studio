import "server-only";

import crypto from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Prisma } from "@prisma/client";
import sharp, { type OverlayOptions } from "sharp";

import { ApiError } from "@/lib/api";
import { audit, auditAs } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { GENRES, storyControlsSchema } from "@/lib/narrative";
import { can, type Principal } from "@/lib/rbac";
import {
  boxOnPage,
  castFacesInput,
  castFacesSystem,
  fromSeedGrid,
  hasTextLayer,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_PAGES,
  importAnswerFromSeedGrid,
  importBook,
  importInput,
  importSettings,
  importSystem,
  parseCastFaces,
  parseImportAnswer,
  textOnlyAnswer,
  viewSize,
  type Box,
  type FacePicture,
  type ImportAnswer,
  type PageForModel,
  type PictureWhere,
} from "@/lib/storybook-import";
import { orgIdOf } from "@/lib/tenant";

import { assertAiAllowance, chatAi, type ChatImage } from "./ai";
import { MAX_CHARACTER_IMAGES } from "./characters";
import { enqueue } from "./jobs";
import { removeStored, resolveKey } from "./storage";
import { getStory, MAX_STORY_CAST, queueScreenplay, STORY_TEXT_MODEL, type StoryView } from "./stories";

/**
 * Storybook PDF import (src/lib/storybook-import.ts holds the pure part).
 *
 *   startStorybookImport  (request)  keeps the PDF, makes the story (IMPORTING), queues story.import
 *   runStorybookImport    (worker)   reads the pages, asks the model, cuts the pictures out, saves the
 *                                    story, its scenes with their pictures, and its cast with portraits
 *
 * Nothing is generated: the pictures are the book's own, so no credits are spent; reading the book
 * uses the plan's AI allowance like writing a story does.
 *
 * Reading, in order: the pages as pictures (Claude when its key is set, else NVIDIA's picture model);
 * when no picture reader answers, a book with a text layer is read from its text alone (scenes and
 * their listed pictures, a cast without portraits); a book of drawn pages waits and is tried again
 * by itself every WAIT_EVERY_MS, up to MAX_WAITS times.
 */

/** NVIDIA's model for reading pages as pictures (the platform's quick model times out on whole books). */
export const IMPORT_VISION_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
/** Reads the book's text with thinking off: about 50 seconds for a 10-page book. */
export const IMPORT_TEXT_MODEL = STORY_TEXT_MODEL;
/** A whole book's answer is long: one call may take this long. */
/**
 * The worker stops any job at 5 minutes, so the reads share that: a short try at
 * the pictures when the text can stand in for them, then the text itself.
 */
const PICTURE_TRY_MS = 90 * 1000;
const PICTURE_ONLY_MS = 4 * 60 * 1000;
const TEXT_READ_MS = 150 * 1000;
const WAIT_EVERY_MS = 2 * 60 * 60 * 1000;
const MAX_WAITS = 12;
const WAITING_NOTE =
  "Picture reading is busy at our AI provider just now, so this storybook is waiting. Tari tries again by itself every two hours; you can leave this page.";

/** Pictures smaller than this (logos, page ornaments) are not offered as scene pictures. */
const MIN_PICTURE_PX = 120;

class ImportRefused extends Error {}

function isPdf(buf: Uint8Array): boolean {
  return buf.length > 5 && String.fromCharCode(buf[0]!, buf[1]!, buf[2]!, buf[3]!, buf[4]!) === "%PDF-";
}

function titleFromFile(name: string): string {
  const base = path.basename(name, path.extname(name)).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return (base || "Imported storybook").slice(0, 120);
}

/** Keeps the uploaded PDF and starts reading it. The story page shows it reading until it is done. */
export async function startStorybookImport(principal: Principal, file: File, request?: Request): Promise<StoryView> {
  const organizationId = orgIdOf(principal);
  if (file.size === 0) throw new ApiError(422, "VALIDATION_FAILED", "That file is empty.");
  if (file.size > IMPORT_MAX_BYTES) throw new ApiError(422, "VALIDATION_FAILED", `A storybook PDF can be at most ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
  const buf = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(buf)) throw new ApiError(422, "VALIDATION_FAILED", "Upload the storybook as a PDF.");
  await assertAiAllowance(organizationId);

  const s = await db.story.create({
    data: {
      organizationId,
      createdById: principal.userId,
      title: titleFromFile(file.name),
      idea: `Imported from the storybook ${file.name}`.slice(0, 2000),
      genres: [GENRES[0]!.key],
      structure: "three-act",
      techniques: [],
      controls: storyControlsSchema.parse({}) as unknown as Prisma.InputJsonValue,
      format: "short",
      status: "IMPORTING",
    },
  });
  const key = `stories/${organizationId}/${s.id}/source.pdf`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf);
  await db.story.update({ where: { id: s.id }, data: { sourceKey: key } });
  await enqueue("story.import", { storyId: s.id, characters: can(principal, "character:write"), fileName: file.name.slice(0, 200) }, { organizationId, dedupeKey: `story.import:${s.id}:0`, maxAttempts: 2 });
  await auditAs(principal, "CREATE", "Story", s.id, { importedFrom: file.name.slice(0, 200), bytes: buf.length }, request);
  return getStory(principal, s.id);
}

/** Reads an imported story's PDF again after it failed. */
export async function retryStorybookImport(principal: Principal, id: string): Promise<StoryView> {
  const s = await db.story.findFirst({ where: { id, organizationId: orgIdOf(principal), archivedAt: null } });
  if (!s) throw new ApiError(404, "NOT_FOUND", "Story not found.");
  if (!s.sourceKey || s.status !== "FAILED") throw new ApiError(409, "CONFLICT", "Only a storybook that could not be read is read again.");
  await db.story.update({ where: { id }, data: { status: "IMPORTING", error: null } });
  await enqueue("story.import", { storyId: id, characters: can(principal, "character:write"), fileName: path.basename(s.title), waits: 0 }, { organizationId: s.organizationId, dedupeKey: `story.import:${id}:${Date.now()}`, maxAttempts: 2 });
  return getStory(principal, id);
}

// ── reading the PDF ─────────────────────────────────────────────────────

interface PagePicture {
  /** The picture's own pixels, as a PNG */
  png: Uint8Array;
  /** Where it sits on the page, in page-raster pixels from the top left */
  box: { left: number; top: number; width: number; height: number };
}

interface ReadPage {
  page: number;
  raster: Buffer | null;
  rasterSize: { width: number; height: number };
  view: { width: number; height: number } | null;
  viewJpeg: Buffer | null;
  pictures: PagePicture[];
  forModel: PageForModel;
}

/** Each page's text and pictures, with a picture of the page as the model will see it. */
export async function readStorybookPdf(bytes: Uint8Array): Promise<ReadPage[]> {
  const { extractImages, extractTextItems, getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes), { isOffscreenCanvasSupported: false, isImageDecoderSupported: false } as never);
  } catch {
    throw new ImportRefused("That PDF could not be opened. Save it again (Print to PDF works) and upload it once more.");
  }
  if (pdf.numPages > IMPORT_MAX_PAGES) throw new ImportRefused(`That storybook has ${pdf.numPages} pages; a storybook of at most ${IMPORT_MAX_PAGES} pages can be brought in.`);
  const { items } = await extractTextItems(pdf);
  const pages: ReadPage[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const vp = (await pdf.getPage(p)).getViewport({ scale: 1 });
    const W = vp.width;
    const H = vp.height;
    const images = (await extractImages(pdf, p, { format: "png" })).filter(
      (im) => im.width >= MIN_PICTURE_PX && im.height >= MIN_PICTURE_PX && im.bounds.width * im.bounds.height >= 0.02 * W * H,
    );
    // The page at about the pictures' own sharpness: the cut-out pictures lose nothing.
    const scale = images.length ? Math.min(3, Math.max(1.5, ...images.map((im) => im.width / Math.max(1, im.bounds.width)))) : 1;
    const rasterSize = { width: Math.round(W * scale), height: Math.round(H * scale) };
    const pictures: PagePicture[] = [];
    const layers: OverlayOptions[] = [];
    for (const im of images) {
      const left = Math.round(im.bounds.x * scale);
      const top = Math.round((H - im.bounds.y - im.bounds.height) * scale);
      const width = Math.round(im.bounds.width * scale);
      const height = Math.round(im.bounds.height * scale);
      // Only the part on the page.
      const l = Math.max(0, left);
      const tp = Math.max(0, top);
      const r = Math.min(rasterSize.width, left + width);
      const b = Math.min(rasterSize.height, top + height);
      if (r - l < 16 || b - tp < 16) continue;
      const placed = await sharp(Buffer.from(im.data as Uint8Array)).resize(width, height, { fit: "fill" }).extract({ left: l - left, top: tp - top, width: r - l, height: b - tp }).png().toBuffer();
      layers.push({ input: placed, left: l, top: tp });
      pictures.push({ png: im.data as Uint8Array, box: { left: l, top: tp, width: r - l, height: b - tp } });
    }
    let raster: Buffer | null = null;
    let view: { width: number; height: number } | null = null;
    let viewJpeg: Buffer | null = null;
    if (layers.length) {
      raster = await sharp({ create: { width: rasterSize.width, height: rasterSize.height, channels: 3, background: "#ffffff" } }).composite(layers).png().toBuffer();
      view = viewSize(rasterSize.width, rasterSize.height);
      viewJpeg = await sharp(raster).resize(view.width, view.height, { fit: "fill" }).jpeg({ quality: 82 }).toBuffer();
    }
    // The text layer, as lines from the top of the page down.
    const rows = new Map<number, Array<{ x: number; w: number; str: string }>>();
    for (const it of items[p - 1] ?? []) {
      const str = it.str.replace(/\s+/g, " ");
      if (!str.trim()) continue;
      const y = Math.round(it.y / 2) * 2;
      const row = rows.get(y) ?? [];
      row.push({ x: it.x, w: it.width, str });
      rows.set(y, row);
    }
    const lines = [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([y, row]) => ({ top: Math.min(1, Math.max(0, 1 - y / H)), text: joinRow(row).replace(/\s+/g, " ").trim().slice(0, 300) }))
      .filter((l) => l.text)
      .slice(0, 80);
    const toView = (bx: PagePicture["box"]): Box => {
      const sx = view ? view.width / rasterSize.width : 1;
      const sy = view ? view.height / rasterSize.height : 1;
      return [bx.left * sx, bx.top * sy, (bx.left + bx.width) * sx, (bx.top + bx.height) * sy];
    };
    pages.push({ page: p, raster, rasterSize, view, viewJpeg, pictures, forModel: { page: p, lines, pictures: pictures.map((pic) => toView(pic.box)), view } });
  }
  return pages;
}

/** Words of one line in reading order, with a space where the PDF leaves a gap between pieces. */
function joinRow(row: Array<{ x: number; w: number; str: string }>): string {
  const sorted = [...row].sort((a, b) => a.x - b.x);
  let out = "";
  let end = -Infinity;
  for (const r of sorted) {
    if (out && r.x - end > 1.5 && !/\s$/.test(out) && !/^\s/.test(r.str)) out += " ";
    out += r.str;
    end = r.x + r.w;
  }
  return out;
}

/** The picture an answer points at, as a JPEG, or null when it points at nothing usable. */
async function cutOut(where: PictureWhere, pages: ReadPage[], opts: { preferBox: boolean; grow: number }): Promise<Buffer | null> {
  if (!where) return null;
  const page = pages[where.page - 1];
  if (!page) return null;
  const listed = where.picture ? page.pictures[where.picture - 1] : undefined;
  const box = page.raster && page.view ? boxOnPage(where.box, page.view, page.rasterSize, opts.grow) : null;
  try {
    if (box && (opts.preferBox || !listed)) return await sharp(page.raster!).extract(box).jpeg({ quality: 90 }).toBuffer();
    if (listed) return await sharp(Buffer.from(listed.png)).jpeg({ quality: 90 }).toBuffer();
  } catch (e) {
    console.warn("[storybook-import] picture not cut out", where, e);
  }
  return null;
}

async function keep(key: string, bytes: Buffer): Promise<void> {
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, bytes);
}

const failureText = (e: unknown) =>
  e instanceof ImportRefused
    ? e.message
    : e instanceof Error && e.name === "AiNotConfiguredError"
      ? "Reading storybooks is not switched on yet. Ask your administrator."
      : e instanceof Error && e.message === "UNUSABLE_ANSWER"
        ? "The storybook could not be read into scenes. Try again; a PDF with clearer pages reads better."
        : e instanceof ApiError
          ? e.message
          : "The storybook could not be read just now. Try again in a few minutes.";
const isRetryable = (e: unknown) => e instanceof Error && (e.name === "AiUnavailableError" || e.message === "UNUSABLE_ANSWER");

/** Errors that waiting will not cure. */
const isFinal = (e: unknown) => e instanceof ImportRefused || (e instanceof Error && (e.name === "AiNotConfiguredError" || e.name === "AiRefusedError"));

type ReadMode = "pictures" | "text";

/** One read of the whole book: as pictures, or from its text alone. */
/** Gives up on a read that runs past its share of the job's time; it counts as unanswered. */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("READ_TIMED_OUT")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function readBook(organizationId: string, fileName: string, pages: ReadPage[], mode: ReadMode, budgetMs: number): Promise<{ answer: ImportAnswer; model: string }> {
  await assertAiAllowance(organizationId);
  const forModel = pages.map((p) => p.forModel);
  const claude = Boolean(env().ANTHROPIC_API_KEY?.trim());
  const images: ChatImage[] = pages.filter((p) => p.viewJpeg).map((p) => ({ mimeType: "image/jpeg", dataBase64: p.viewJpeg!.toString("base64") }));
  const r = await withDeadline(
    mode === "pictures"
      ? chatAi({
          system: importSystem(),
          messages: [{ role: "user", content: importInput(fileName, forModel), images }],
          // Claude reads pictures best whenever its key is set; else NVIDIA's picture model.
          provider: claude ? "anthropic" : "nvidia",
          modelFor: { nvidia: IMPORT_VISION_MODEL },
          thinking: false,
          maxTokens: 16000,
          timeoutMs: budgetMs,
          organizationId,
          feature: "story_import",
          vision: true,
          seedBackup: true,
        })
      : chatAi({
          system: importSystem({ textOnly: true }),
          messages: [{ role: "user", content: importInput(fileName, forModel, { textOnly: true }) }],
          // Claude first when its key is set, else NVIDIA's text read with thinking off.
          provider: claude ? "anthropic" : "nvidia",
          modelFor: { nvidia: IMPORT_TEXT_MODEL },
          thinking: false,
          maxTokens: 16000,
          timeoutMs: budgetMs,
          organizationId,
          feature: "story_import",
          vision: false,
        }),
    budgetMs,
  );
  const answer = parseImportAnswer(r.text);
  if (!answer) {
    console.warn(`[storybook-import] unusable ${mode} answer from ${r.model}: ${r.text.replace(/\s+/g, " ").slice(0, 300)}`);
    throw new Error("UNUSABLE_ANSWER");
  }
  // Seed (the BytePlus backup) gives its boxes on a 0–1000 grid of each page view.
  const read = r.provider === "byteplus" ? importAnswerFromSeedGrid(answer, pages.map((p) => p.view ?? null)) : answer;
  return { answer: mode === "text" ? textOnlyAnswer(read) : read, model: r.model };
}

/** The worker's step: reads the PDF and saves the story it tells. */
export async function runStorybookImport(storyId: string, opts: { characters: boolean; fileName?: string; waits?: number }, finalAttempt: boolean): Promise<void> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  if (!s || s.status !== "IMPORTING" || s.archivedAt || !s.sourceKey) return;
  const fileName = opts.fileName ?? s.title;
  try {
    const pages = await readStorybookPdf(new Uint8Array(await readFile(resolveKey(s.sourceKey))));
    const pictured = pages.some((p) => p.viewJpeg);
    const textLayer = hasTextLayer(pages.map((p) => p.forModel));
    if (!pictured && pages.every((p) => p.forModel.lines.length === 0)) throw new ImportRefused("That PDF has no text or pictures that can be read.");

    let read: { answer: ImportAnswer; model: string; mode: ReadMode } | null = null;
    let pictureError: unknown = null;
    if (pictured) {
      try {
        read = { ...(await readBook(s.organizationId, fileName, pages, "pictures", textLayer ? PICTURE_TRY_MS : PICTURE_ONLY_MS)), mode: "pictures" };
      } catch (e) {
        if (e instanceof ImportRefused) throw e;
        pictureError = e;
        console.warn(`[storybook-import] ${s.id}: pages could not be read as pictures${textLayer ? "; reading the text instead" : ""}:`, e instanceof Error ? e.message : e);
      }
    }
    if (!read && textLayer) read = { ...(await readBook(s.organizationId, fileName, pages, "text", TEXT_READ_MS)), mode: "text" };
    if (!read) {
      // Drawn pages and no picture reader answering: wait, and try again by itself.
      const waits = opts.waits ?? 0;
      const unanswered = pictureError && !isFinal(pictureError) && !(pictureError instanceof Error && pictureError.message === "UNUSABLE_ANSWER");
      if (unanswered && waits < MAX_WAITS) {
        await db.story.updateMany({ where: { id: s.id, status: "IMPORTING" }, data: { error: WAITING_NOTE } });
        await enqueue(
          "story.import",
          { storyId: s.id, characters: opts.characters, fileName, waits: waits + 1 },
          { organizationId: s.organizationId, dedupeKey: `story.import:${s.id}:wait:${waits + 1}:${Date.now()}`, runAt: new Date(Date.now() + WAIT_EVERY_MS), maxAttempts: 2 },
        );
        return;
      }
      throw pictureError ?? new Error("UNUSABLE_ANSWER");
    }
    await saveImport(s.id, read.answer, pages, opts.characters, read.mode);
  } catch (error) {
    if (isRetryable(error) && !finalAttempt) throw error;
    console.error(`[storybook-import] failed for ${s.id}`, error);
    await db.story.updateMany({ where: { id: s.id, status: "IMPORTING" }, data: { status: "FAILED", error: failureText(error) } });
  }
}

/** Saves what the model read: the storybook, each scene with its picture, and the cast with portraits. */
async function saveImport(storyId: string, answer: ImportAnswer, pages: ReadPage[], withCharacters: boolean, readFrom: ReadMode): Promise<void> {
  const s = await db.story.findUniqueOrThrow({ where: { id: storyId } });
  const book = importBook(answer);
  const settings = importSettings(answer);
  const { scenes, ...meta } = book;
  const stem = `stories/${s.organizationId}/${s.id}/import`;

  // The cast: a character of the same name in the team's library is used, else one is made.
  const castIds: string[] = [];
  let portraits = 0;
  if (withCharacters) {
    for (const [i, ch] of answer.characters.slice(0, MAX_STORY_CAST).entries()) {
      const same = await db.character.findFirst({
        where: { organizationId: s.organizationId, archivedAt: null, name: { equals: ch.name.trim(), mode: "insensitive" } },
        orderBy: { createdAt: "asc" },
        select: { id: true, _count: { select: { images: true } } },
      });
      const description = [ch.look, ch.role && `Role: ${ch.role}`, ch.voice && `Voice: ${ch.voice}`].filter(Boolean).join(". ").slice(0, 600);
      const c =
        same ??
        (await db.character.create({
          data: { organizationId: s.organizationId, brandId: s.brandId, name: ch.name.slice(0, 80), description, createdById: s.createdById },
          select: { id: true, _count: { select: { images: true } } },
        }));
      if (!castIds.includes(c.id)) castIds.push(c.id);
      if (c._count.images >= MAX_CHARACTER_IMAGES) continue;
      const face = await cutOut(ch.portrait, pages, { preferBox: true, grow: 0.12 });
      if (!face) continue;
      const key = `${stem}/cast-${i + 1}-${crypto.randomBytes(3).toString("hex")}.jpg`;
      await keep(key, face);
      await db.characterImage.create({ data: { characterId: c.id, storageKey: key, mimeType: "image/jpeg", fileSizeBytes: face.length, sortOrder: c._count.images } });
      portraits++;
    }
  }

  // Each scene's own picture from the book.
  const scenePictures: Array<Buffer | null> = [];
  for (const sc of answer.scenes) scenePictures.push(await cutOut(sc.picture, pages, { preferBox: false, grow: 0 }));

  const controls = storyControlsSchema.parse({ ...storyControlsSchema.parse(s.controls ?? {}), pictureStyle: settings.pictureStyle, culture: settings.culture.slice(0, 200) });
  const saved = await db.$transaction(async (tx) => {
    const won = await tx.story.updateMany({
      where: { id: s.id, status: "IMPORTING" },
      data: {
        status: "READY",
        title: meta.title.slice(0, 120),
        idea: (answer.logline || meta.premise).slice(0, 2000).padEnd(10, "."),
        genres: settings.genres,
        format: settings.format,
        controls: controls as unknown as Prisma.InputJsonValue,
        book: meta as unknown as Prisma.InputJsonValue,
        characterIds: castIds,
        error: null,
      },
    });
    if (won.count !== 1) return null;
    await tx.storyScene.deleteMany({ where: { storyId: s.id } });
    const rows = [];
    for (const [i, sc] of scenes.entries()) {
      rows.push(await tx.storyScene.create({ data: { storyId: s.id, organizationId: s.organizationId, position: i + 1, data: sc as unknown as Prisma.InputJsonValue }, select: { id: true } }));
    }
    return rows;
  });
  if (!saved) return;

  // A book read again replaces its scenes, so the pictures of the scenes it had go too
  // (unless something else already uses one: a submission, or a picture made from it).
  const earlier = await db.generatedAsset.findMany({
    where: {
      organizationId: s.organizationId,
      model: "storybook-import",
      metadata: { path: ["attachTo", "storyId"], equals: s.id },
      submissions: { none: {} },
      children: { none: {} },
    },
    select: { id: true, storageKey: true },
  });
  if (earlier.length) {
    await db.generatedAsset.deleteMany({ where: { id: { in: earlier.map((a) => a.id) } } });
    for (const a of earlier) if (a.storageKey) await removeStored(a.storageKey);
  }

  // The scene pictures become finished pictures of their scenes (no credits: they are the book's own).
  let pictured = 0;
  for (const [i, row] of saved.entries()) {
    const bytes = scenePictures[i];
    if (!bytes) continue;
    const key = `${stem}/scene-${i + 1}-${crypto.randomBytes(3).toString("hex")}.jpg`;
    await keep(key, bytes);
    const dims = await sharp(bytes).metadata();
    await db.generatedAsset.create({
      data: {
        organizationId: s.organizationId,
        status: "READY",
        mediaType: "IMAGE",
        model: "storybook-import",
        prompt: `${scenes[i]!.title}: ${scenes[i]!.visual}`.slice(0, 2000),
        requestId: `import_${crypto.randomUUID()}`,
        createdById: s.createdById,
        storageKey: key,
        mimeType: "image/jpeg",
        fileSizeBytes: bytes.length,
        readyAt: new Date(),
        aspectRatio: dims.width && dims.height ? (dims.width >= dims.height ? "16:9" : "3:4") : null,
        metadata: { mode: "image", source: "storybook-import", attachTo: { kind: "scene", id: row.id, storyId: s.id } } as Prisma.InputJsonObject,
      },
    });
    pictured++;
  }
  await audit({
    organizationId: s.organizationId,
    userId: s.createdById,
    action: "STORY_IMPORT",
    entity: "Story",
    entityId: s.id,
    changes: { pages: pages.length, scenes: scenes.length, pictured, characters: castIds.length, portraits, readFrom },
  });
  // A book tells its scenes in captions; the film needs people talking and dressed the same
  // scene to scene. The screenplay pass writes that next, by itself.
  await queueScreenplay(s.id, s.organizationId).catch((e) => console.warn(`[storybook-import] ${s.id}: screenplay not queued`, e));
  // A book read from its text has no faces for its cast: they are found in its own pictures next.
  if (withCharacters && pictured > 0 && portraits < castIds.length) {
    await enqueue("story.cast-faces", { storyId: s.id }, { organizationId: s.organizationId, dedupeKey: `story.cast-faces:${s.id}`, maxAttempts: 2 }).catch((e) =>
      console.warn(`[storybook-import] ${s.id}: cast faces not queued`, e),
    );
  }
}

/** The most scene pictures shown to the face finder at once, and their longest side as sent. */
const FACE_PICTURES = 10;
const FACE_VIEW = 768;

/**
 * The worker's step after a book is read: each character with no picture yet gets their face cut
 * from the book's own scene pictures (the picture reader says where they are seen best), so every
 * picture and clip after this draws them as the book does. Free: it uses the AI allowance like the
 * read. A character the reader is unsure of is left without one.
 */
export async function runCastFaces(storyId: string): Promise<{ found: number; wanted: number }> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  if (!s || s.archivedAt || s.status !== "READY" || !s.characterIds.length) return { found: 0, wanted: 0 };
  const book = (s.book ?? {}) as { characters?: Array<{ name: string; look?: string; outfit?: string }> };
  const library = await db.character.findMany({
    where: { id: { in: s.characterIds }, organizationId: s.organizationId, archivedAt: null },
    select: { id: true, name: true, description: true, _count: { select: { images: true } } },
  });
  const missing = library.filter((c) => c._count.images === 0);
  if (!missing.length) return { found: 0, wanted: 0 };
  const told = new Map((book.characters ?? []).map((c) => [c.name.trim().toLowerCase(), c]));
  const wanted = missing.map((c) => {
    const b = told.get(c.name.trim().toLowerCase());
    return { name: c.name, look: (b?.look || c.description || "").slice(0, 300), outfit: (b?.outfit ?? "").slice(0, 200) };
  });

  const [assets, scenes] = await Promise.all([
    db.generatedAsset.findMany({
      where: { organizationId: s.organizationId, mediaType: "IMAGE", status: "READY", archivedAt: null, model: "storybook-import", storageKey: { not: null }, metadata: { path: ["attachTo", "storyId"], equals: s.id } },
      select: { storageKey: true, metadata: true },
    }),
    db.storyScene.findMany({ where: { storyId: s.id }, orderBy: { position: "asc" }, select: { id: true, position: true, data: true } }),
  ]);
  const sceneOfId = new Map(scenes.map((x) => [x.id, x]));
  const names = new Set(wanted.map((w) => w.name.toLowerCase()));
  // Pictures whose scenes name the most of the characters still to find come first, then in story order.
  const candidates = assets
    .map((a) => {
      const sc = sceneOfId.get(((a.metadata ?? {}) as { attachTo?: { id?: string } }).attachTo?.id ?? "");
      const d = (sc?.data ?? {}) as { title?: string; characters?: unknown[] };
      const people = (d.characters ?? []).filter((n): n is string => typeof n === "string");
      return { key: a.storageKey!, position: sc?.position ?? 1e9, title: d.title ?? "", people, hits: people.filter((n) => names.has(n.toLowerCase())).length };
    })
    .filter((c) => c.position < 1e9)
    .sort((a, b) => b.hits - a.hits || a.position - b.position)
    .slice(0, FACE_PICTURES)
    .sort((a, b) => a.position - b.position);
  if (!candidates.length) return { found: 0, wanted: wanted.length };

  await assertAiAllowance(s.organizationId);
  const shown: Array<{ full: Buffer; size: { width: number; height: number }; view: { width: number; height: number }; jpeg: Buffer }> = [];
  const pictures: FacePicture[] = [];
  for (const c of candidates) {
    try {
      const full = await readFile(resolveKey(c.key));
      const meta = await sharp(full).metadata();
      if (!meta.width || !meta.height) continue;
      const k = Math.min(1, FACE_VIEW / Math.max(meta.width, meta.height));
      const view = { width: Math.round(meta.width * k), height: Math.round(meta.height * k) };
      const jpeg = await sharp(full).resize(view.width, view.height, { fit: "fill" }).jpeg({ quality: 82 }).toBuffer();
      shown.push({ full, size: { width: meta.width, height: meta.height }, view, jpeg });
      pictures.push({ n: pictures.length + 1, view, scene: `scene ${c.position}${c.title ? `: ${c.title}` : ""}`, people: c.people });
    } catch (e) {
      console.warn(`[cast-faces] ${s.id}: picture not read`, c.key, e);
    }
  }
  if (!pictures.length) return { found: 0, wanted: wanted.length };

  const claude = Boolean(env().ANTHROPIC_API_KEY?.trim());
  const r = await chatAi({
    system: castFacesSystem(),
    messages: [{ role: "user", content: castFacesInput(pictures, wanted), images: shown.map((p) => ({ mimeType: "image/jpeg", dataBase64: p.jpeg.toString("base64") })) }],
    // As the read: Claude when its key is set, else NVIDIA's picture model.
    provider: claude ? "anthropic" : "nvidia",
    modelFor: { nvidia: IMPORT_VISION_MODEL },
    thinking: false,
    maxTokens: 2000,
    timeoutMs: 180_000,
    organizationId: s.organizationId,
    feature: "story_import",
    vision: true,
    seedBackup: true,
  });
  const faces = parseCastFaces(r.text, wanted.map((w) => w.name), pictures.length).map((f) =>
    // Seed (the BytePlus backup) gives its boxes on a 0–1000 grid of each picture.
    r.provider === "byteplus" ? { ...f, box: fromSeedGrid(f.box, shown[f.picture - 1]!.view) as typeof f.box } : f,
  );
  let found = 0;
  for (const f of faces) {
    const c = missing.find((m) => m.name === f.name)!;
    const pic = shown[f.picture - 1]!;
    const box = boxOnPage(f.box, pic.view, pic.size, 0.15);
    if (!box) continue;
    const bytes = await sharp(pic.full).extract(box).jpeg({ quality: 90 }).toBuffer();
    // Checked again: a picture the person added meanwhile stays the character's first.
    const now = await db.characterImage.count({ where: { characterId: c.id } });
    if (now > 0) continue;
    const key = `stories/${s.organizationId}/${s.id}/import/face-${crypto.randomBytes(4).toString("hex")}.jpg`;
    await keep(key, bytes);
    await db.characterImage.create({ data: { characterId: c.id, storageKey: key, mimeType: "image/jpeg", fileSizeBytes: bytes.length, sortOrder: 0 } });
    found++;
  }
  console.log(`[cast-faces] ${s.id}: ${found} of ${wanted.length} faces from ${pictures.length} pictures (${r.model})`);
  await audit({ organizationId: s.organizationId, userId: s.createdById, action: "STORY_IMPORT", entity: "Story", entityId: s.id, changes: { castFaces: found, wanted: wanted.length, pictures: pictures.length } });
  return { found, wanted: wanted.length };
}
