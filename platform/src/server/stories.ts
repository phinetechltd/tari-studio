import "server-only";

import type { Prisma, Story, StoryScene as SceneRow } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { auditAs } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  bookSeconds,
  developInput,
  developSystem,
  directionsInput,
  directionsSystem,
  formatOf,
  parseBook,
  parseDirections,
  parseSceneRewrite,
  sceneRewriteInput,
  sceneRewriteSystem,
  sceneSchema,
  sceneToScript,
  storyControlsSchema,
  storyInputSchema,
  type StoryBook,
  type StoryCharacter,
  type StoryContext,
  type StoryDirection,
  type StoryInput,
  type StoryScene,
} from "@/lib/narrative";
import { editOf, type SceneEdit } from "@/lib/film";
import { FAMILIES, type GenerationMode } from "@/lib/generation-models";
import { byKey, GENRES, type PictureStyle, type StoryControls } from "@/lib/narrative";
import { characterPortraitPrompt, fitReferences, referencedCharacters, scenePicturePrompt, themePicturePrompt, withStyle } from "@/lib/story-visuals";
import { applyScreenplay, needsScreenplay, parseScreenplay, screenplayInput, screenplaySystem } from "@/lib/screenplay";
import { scriptText, type StudioChoices } from "@/lib/prompt-recipes";
import type { Principal } from "@/lib/rbac";
import { orgIdOf } from "@/lib/tenant";
import type { ListQuery } from "@/lib/list-query";
import { orderFor, STORY_STAGES } from "@/lib/list-specs";
import { paged, type Paged, type PageRequest } from "@/lib/pagination";

import { assertAiAllowance, generateAi, generateForOrganization } from "./ai";
import { modelByKey, modelsForMode, resolveModel } from "./ai-models";
import { characterSchema, createCharacter } from "./characters";
import { styleReferences } from "./story-style-refs";
import { assetView, creditsFor, requestGeneration } from "./generation";
import { enqueue } from "./jobs";
import { getPricing } from "./pricing-store";
import { promptFacts } from "./prompt-context";
import { wallet } from "./credits";
import { createThread, generateFromQuote, quoteFromScript, referenceQuote, startQuoteFrom, type ScriptMeta } from "./studio";
import type { StoredAttachment } from "./studio-attachments";

/**
 * Story Studio: an idea becomes story directions, the person picks one, and it
 * is developed into a storybook whose scenes can each be produced as a clip.
 *
 *   createStory      (request)  saves the idea and queues story.directions
 *   runDirections    (worker)   writes 3 to 5 directions          DIRECTIONS -> CHOOSING
 *   chooseDirection  (request)  records the pick, queues story.develop
 *   runDevelop       (worker)   writes the storybook and scenes   DEVELOPING -> READY
 *   produceScene     (request)  turns a scene into a priced Studio quote; Generate spends credits
 *
 * Writing uses the plan's AI writing allowance; producing uses credits, shown on the quote first.
 * The long AI calls run in the worker so no request waits on them; a run that cannot finish
 * leaves the story FAILED with a reason the person can act on, never stuck.
 */

/** IMPORTING: a storybook PDF is being read into the story (src/server/storybook-import.ts). */
export type StoryStatus = "DIRECTIONS" | "CHOOSING" | "DEVELOPING" | "IMPORTING" | "READY" | "FAILED";

const DIRECTIONS_TIMEOUT_MS = 120_000;
const DEVELOP_TIMEOUT_MS = 240_000;
const REWRITE_TIMEOUT_MS = 45_000;
/** The screenplay pass writes every scene's lines in one go; it fits the worker's five minutes. */
/** NVIDIA's model for long story writing: it reads a whole book and answers in under a minute. */
export const STORY_TEXT_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const SCREENPLAY_TIMEOUT_MS = 240_000;

type BookMeta = Omit<StoryBook, "scenes">;

// ── reading ─────────────────────────────────────────────────────────────

function inputOf(s: Story): StoryInput {
  return storyInputSchema.parse({
    idea: s.idea,
    genres: s.genres,
    structure: s.structure,
    techniques: s.techniques,
    controls: storyControlsSchema.parse(s.controls ?? {}),
    format: s.format,
    language: s.language,
    brandId: s.brandId,
    characterIds: s.characterIds,
  });
}

async function contextFor(s: Pick<Story, "organizationId" | "brandId" | "characterIds" | "idea">): Promise<StoryContext> {
  const facts = await promptFacts(s.organizationId, { mode: "video", prompt: s.idea, brandId: s.brandId, characterIds: s.characterIds });
  return { brand: facts.brand, characters: facts.characters };
}

async function owned(principal: Principal, id: string): Promise<Story> {
  const s = await db.story.findFirst({ where: { id, organizationId: orgIdOf(principal), archivedAt: null } });
  if (!s) throw new ApiError(404, "NOT_FOUND", "Story not found.");
  return s;
}

const sceneOf = (row: Pick<SceneRow, "data">): StoryScene => sceneSchema.parse(row.data);

export interface SceneView extends StoryScene {
  id: string;
  position: number;
  /** About what one take costs on the default video model, before any change on the quote */
  estimateCredits: number;
  /** The scene's quote in the Studio: what Generate will cost, and whether it was generated */
  quote: { messageId: string; generated: boolean; credits: number | null; model: string | null; seconds: number | null } | null;
  asset: { id: string; status: string; fileUrl: string | null; error: string | null; mediaType: string; durationSeconds: number | null } | null;
  /** The scene's picture ("Create picture"): the newest one, which the clip can start from */
  picture: { id: string; status: string; fileUrl: string | null; error: string | null } | null;
  /** What a picture costs on the model it would use */
  pictureCredits: number;
  /** Whether the scene's quote starts its clip from the picture */
  startsFromPicture: boolean;
  /** In the film or not, and the trims */
  edit: SceneEdit;
  /** Pictures and clips put into the scene, where they play, and where to see them */
  inserts: Array<{ id: string; kind: "IMAGE" | "VIDEO"; name: string; at: number | null; seconds: number | null; url: string }>;
}

export interface FilmView {
  status: "ASSEMBLING" | "READY" | "FAILED";
  error: string | null;
  seconds: number | null;
  burnCaptions: boolean;
  builtAt: string | null;
  asset: { id: string; fileUrl: string | null } | null;
  hasCaptions: boolean;
}

export interface StoryView {
  id: string;
  title: string;
  idea: string;
  status: StoryStatus;
  error: string | null;
  /** Read in from a storybook PDF rather than written here */
  imported: boolean;
  /** The screenplay pass (src/lib/screenplay.ts): being written, or the last one could not finish */
  screenplay: { state: "writing" | "failed" | null; needed: boolean };
  /** The picture every scene is drawn to match: made for the story, or the read-in book's first picture */
  theme: { id: string; status: string; fileUrl: string | null; error: string | null; source: "made" | "book" } | null;
  /** What drawing the theme picture costs */
  themeCredits: number;
  genres: string[];
  structure: string;
  techniques: string[];
  controls: z.infer<typeof storyControlsSchema>;
  format: string;
  language: string;
  brand: { id: string; name: string } | null;
  characterIds: string[];
  directions: StoryDirection[];
  chosen: number | null;
  chosenNote: string | null;
  book: BookMeta | null;
  scenes: SceneView[];
  totalSeconds: number;
  estimateCredits: number;
  threadId: string | null;
  film: FilmView | null;
  /** The book's characters, each with its library character and portrait when it has one */
  cast: CastView[];
  createdAt: string;
  updatedAt: string;
}

export async function getStory(principal: Principal, id: string): Promise<StoryView> {
  const s = await owned(principal, id);
  return storyView(s);
}

/** One of the book's characters as the team's library knows it. */
export interface CastView {
  index: number;
  name: string;
  role: string;
  /** The library character it is mapped to, by name */
  characterId: string | null;
  /** Its first picture, when it has one */
  picture: string | null;
  /** A portrait is being drawn */
  drawing: boolean;
}

const nameKey = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();

/** The book's characters mapped to the story's library characters by name, with their portraits. */
async function castOf(s: Pick<Story, "organizationId" | "characterIds" | "book">): Promise<CastView[]> {
  const book = s.book as unknown as BookMeta | null;
  if (!book?.characters?.length) return [];
  const library = s.characterIds.length
    ? await db.character.findMany({
        where: { id: { in: s.characterIds }, organizationId: s.organizationId, archivedAt: null },
        select: { id: true, name: true, images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1, select: { id: true } } },
      })
    : [];
  const byName = new Map(library.map((c) => [nameKey(c.name), c]));
  const ids = library.map((c) => c.id);
  const pending = ids.length
    ? await db.generatedAsset.findMany({
        where: { organizationId: s.organizationId, mediaType: "IMAGE", status: { in: ["DRAFT", "GENERATING"] }, archivedAt: null, OR: ids.map((id) => ({ metadata: { path: ["attachTo", "id"], equals: id } })) },
        select: { metadata: true },
      })
    : [];
  const drawing = new Set(pending.map((p) => (p.metadata as { attachTo?: { id?: string } } | null)?.attachTo?.id).filter(Boolean));
  return book.characters.map((ch, index) => {
    const c = byName.get(nameKey(ch.name));
    return {
      index,
      name: ch.name,
      role: ch.role ?? "",
      characterId: c?.id ?? null,
      picture: c?.images[0] ? `/api/characters/images/${c.images[0].id}` : null,
      drawing: Boolean(c && drawing.has(c.id)),
    };
  });
}

async function storyView(s: Story): Promise<StoryView> {
  const [rows, brand, pricing, model] = await Promise.all([
    db.storyScene.findMany({ where: { storyId: s.id }, orderBy: { position: "asc" } }),
    s.brandId ? db.brand.findUnique({ where: { id: s.brandId }, select: { id: true, name: true } }) : null,
    getPricing(),
    resolveModel("video", null).catch(() => null),
  ]);
  const quoteIds = rows.map((r) => r.quoteMessageId).filter((x): x is string => Boolean(x));
  const quotes = quoteIds.length ? await db.studioMessage.findMany({ where: { id: { in: quoteIds }, organizationId: s.organizationId }, select: { id: true, assetId: true, meta: true } }) : [];
  // Each scene's newest picture (src/lib/story-visuals.ts), found by the story they were made for.
  const pictureRows = rows.length
    ? await db.generatedAsset.findMany({ where: { organizationId: s.organizationId, mediaType: "IMAGE", archivedAt: null, metadata: { path: ["attachTo", "storyId"], equals: s.id } }, orderBy: { createdAt: "desc" }, take: 200 })
    : [];
  const pictureByScene = new Map<string, (typeof pictureRows)[number]>();
  for (const p of pictureRows) {
    const sceneId = (p.metadata as { attachTo?: { id?: string } } | null)?.attachTo?.id;
    if (!sceneId) continue;
    const have = pictureByScene.get(sceneId);
    // The newest one, but a finished picture is not hidden by a newer one that failed.
    if (!have || (have.status === "FAILED" && p.status === "READY")) pictureByScene.set(sceneId, p);
  }
  // A cast with library pictures is drawn from them (a model that works from pictures, priced as such).
  const castPictures = s.characterIds.length ? await db.characterImage.count({ where: { characterId: { in: s.characterIds }, character: { organizationId: s.organizationId } } }) : 0;
  const order = new Map(rows.map((r) => [r.id, r.position]));
  const theme = themeFrom(pictureRows, (id) => order.get(id) ?? 1e9);
  const one: StoredAttachment[] = [{ key: "", mimeType: "image/png", kind: "IMAGE" }];
  // A scene is drawn from the theme picture and the cast's pictures: priced as a picture from references.
  const pictureCredits = await picturePlan(s, castPictures || theme.ready ? one : [])
    .then((p) => p.credits)
    .catch(() => pricing.imageCredits);
  // The theme picture is drawn from the cast's faces and the style's pictures.
  const themeCredits = await picturePlan(s, castPictures || (await styleReferences(storyControlsSchema.parse(s.controls ?? {}).pictureStyle)).length ? one : [])
    .then((p) => p.credits)
    .catch(() => pricing.imageCredits);
  const themeView = theme.latest ? { ...assetView(theme.latest as Parameters<typeof assetView>[0]), source: theme.source! } : null;
  const quoteCost = new Map<string, { credits: number | null; model: string | null; seconds: number | null }>();
  for (const q of quotes) {
    const m = q.meta as { mode?: string; seconds?: number | null; modelKey?: string | null } | null;
    const qm = m?.modelKey ? await modelByKey(m.modelKey) : null;
    quoteCost.set(q.id, {
      credits: m?.mode ? creditsFor(pricing, m.mode as Parameters<typeof creditsFor>[1], m.seconds ?? undefined, qm ?? undefined) : null,
      model: qm?.label ?? null,
      seconds: m?.seconds ?? null,
    });
  }
  const assetIds = quotes.map((q) => q.assetId).filter((x): x is string => Boolean(x));
  const assets = assetIds.length ? await db.generatedAsset.findMany({ where: { id: { in: assetIds }, organizationId: s.organizationId } }) : [];
  const quoteById = new Map(quotes.map((q) => [q.id, q]));
  const assetById = new Map(assets.map((a) => [a.id, assetView(a)]));

  const scenes: SceneView[] = rows.map((r) => {
    const data = sceneOf(r);
    const q = r.quoteMessageId ? quoteById.get(r.quoteMessageId) : undefined;
    const a = q?.assetId ? assetById.get(q.assetId) : undefined;
    const pic = pictureByScene.get(r.id);
    const pv = pic ? assetView(pic) : null;
    const qm = q?.meta as { mode?: string; parentAssetId?: string | null } | null | undefined;
    return {
      ...data,
      id: r.id,
      position: r.position,
      estimateCredits: creditsFor(pricing, "video", data.seconds, model ?? undefined),
      quote: q ? { messageId: q.id, generated: Boolean(q.assetId), ...(quoteCost.get(q.id) ?? { credits: null, model: null, seconds: null }) } : null,
      asset: a ? { id: a.id, status: a.status, fileUrl: a.fileUrl, error: a.error, mediaType: a.mediaType, durationSeconds: a.durationSeconds } : null,
      picture: pv ? { id: pv.id, status: pv.status, fileUrl: pv.fileUrl, error: pv.error } : null,
      pictureCredits,
      startsFromPicture: Boolean(qm?.mode === "animate" && qm.parentAssetId),
      edit: editOf(r.edit),
      inserts: editOf(r.edit).inserts.map((x) => ({
        id: x.id,
        kind: x.kind,
        name: x.name,
        at: x.at,
        seconds: x.seconds,
        url: x.source === "asset" ? `/api/content/assets/${x.ref}/file` : `/api/stories/${s.id}/scenes/${r.id}/inserts/${x.id}`,
      })),
    };
  });
  const directions = Array.isArray(s.directions) ? (s.directions as unknown as StoryDirection[]) : [];
  const f = s.film && typeof s.film === "object" && !Array.isArray(s.film) ? (s.film as { status?: string; error?: string | null; seconds?: number | null; burnCaptions?: boolean; builtAt?: string | null; assetId?: string | null; captionsKey?: string | null }) : null;
  const filmAsset = f?.assetId ? await db.generatedAsset.findFirst({ where: { id: f.assetId, organizationId: s.organizationId } }) : null;
  const film: FilmView | null = f?.status
    ? {
        status: f.status as FilmView["status"],
        error: f.error ?? null,
        seconds: f.seconds ?? null,
        burnCaptions: Boolean(f.burnCaptions),
        builtAt: f.builtAt ?? null,
        asset: filmAsset ? { id: filmAsset.id, fileUrl: assetView(filmAsset).fileUrl } : null,
        hasCaptions: Boolean(f.captionsKey),
      }
    : null;
  return {
    id: s.id,
    title: s.title,
    idea: s.idea,
    status: s.status as StoryStatus,
    error: s.error,
    imported: Boolean(s.sourceKey),
    screenplay: { state: await screenplayState(s.id), needed: needsScreenplay(scenes) },
    theme: themeView ? { id: themeView.id, status: themeView.status, fileUrl: themeView.fileUrl, error: themeView.error, source: themeView.source } : null,
    themeCredits,
    genres: s.genres,
    structure: s.structure,
    techniques: s.techniques,
    controls: storyControlsSchema.parse(s.controls ?? {}),
    format: s.format,
    language: s.language,
    brand,
    characterIds: s.characterIds,
    directions,
    chosen: s.chosen,
    chosenNote: s.chosenNote,
    book: (s.book as unknown as BookMeta | null) ?? null,
    scenes,
    totalSeconds: bookSeconds(scenes),
    estimateCredits: scenes.reduce((n, x) => n + x.estimateCredits, 0),
    threadId: s.threadId,
    film,
    cast: await castOf(s),
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export async function listStories(organizationId: string, opts: { q?: string; take?: number } = {}) {
  const rows = await db.story.findMany({
    where: { organizationId, archivedAt: null, ...(opts.q ? { OR: [{ title: { contains: opts.q, mode: "insensitive" } }, { idea: { contains: opts.q, mode: "insensitive" } }] } : {}) },
    orderBy: { updatedAt: "desc" },
    take: Math.min(200, opts.take ?? 100),
    select: { id: true, title: true, idea: true, status: true, format: true, genres: true, structure: true, updatedAt: true, brand: { select: { id: true, name: true } }, _count: { select: { scenes: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    idea: r.idea,
    status: r.status as StoryStatus,
    format: r.format,
    genres: r.genres,
    structure: r.structure,
    brand: r.brand,
    scenes: r._count.scenes,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/**
 * One page of the team's stories, with the sort, search and stage filter of the Stories list
 * (src/lib/list-specs.ts STORY_LIST). The query comes from readListQuery, so only allowed values arrive.
 */
export async function listStoriesPage(organizationId: string, query: ListQuery, req: PageRequest): Promise<Paged<ReturnType<typeof storyRow>> & { all: number }> {
  const archived = query.filters.show === "archived";
  const stage = query.filters.stage as keyof typeof STORY_STAGES | undefined;
  const base: Prisma.StoryWhereInput = { organizationId, archivedAt: archived ? { not: null } : null };
  const where: Prisma.StoryWhereInput = {
    ...base,
    ...(stage && STORY_STAGES[stage] ? { status: { in: [...STORY_STAGES[stage]] } } : {}),
    ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" } }, { idea: { contains: query.q, mode: "insensitive" } }] } : {}),
  };
  const orderBy = orderFor(query.sort, { updated: { updatedAt: "desc" }, newest: { createdAt: "desc" }, oldest: { createdAt: "asc" }, title: { title: "asc" } }, { updatedAt: "desc" });
  const [rows, total, all] = await Promise.all([
    db.story.findMany({ where, orderBy, skip: req.skip, take: req.take, select: STORY_ROW }),
    db.story.count({ where }),
    db.story.count({ where: base }),
  ]);
  return { ...paged(rows.map(storyRow), total, req), all };
}

const STORY_ROW = {
  id: true,
  title: true,
  idea: true,
  status: true,
  format: true,
  genres: true,
  structure: true,
  updatedAt: true,
  brand: { select: { id: true, name: true } },
  _count: { select: { scenes: true } },
} satisfies Prisma.StorySelect;

function storyRow(r: Prisma.StoryGetPayload<{ select: typeof STORY_ROW }>) {
  return {
    id: r.id,
    title: r.title,
    idea: r.idea,
    status: r.status as StoryStatus,
    format: r.format,
    genres: r.genres,
    structure: r.structure,
    brand: r.brand,
    scenes: r._count.scenes,
    updatedAt: r.updatedAt.toISOString(),
  };
}

// ── creating and choosing ───────────────────────────────────────────────

/** The idea as a title until the writer names the story: whole words, at most 80 characters. */
export function workingTitle(idea: string): string {
  const flat = idea.replace(/\s+/g, " ").trim();
  if (flat.length <= 80) return flat;
  const cut = flat.slice(0, 79);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[,.;:!?-]+$/, "")}…`;
}

export async function createStory(principal: Principal, raw: unknown, request?: Request): Promise<StoryView> {
  const organizationId = orgIdOf(principal);
  const input = storyInputSchema.parse(raw);
  if (input.brandId) {
    const b = await db.brand.findFirst({ where: { id: input.brandId, organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!b) throw new ApiError(422, "VALIDATION_FAILED", "Pick one of your own brands.");
  }
  if (input.characterIds.length) {
    const n = await db.character.count({ where: { id: { in: input.characterIds }, organizationId, archivedAt: null } });
    if (n !== new Set(input.characterIds).size) throw new ApiError(422, "VALIDATION_FAILED", "One of the characters is not available.");
  }
  // Refused now, rather than failing later in the worker, when the month's AI writing is used up.
  await assertAiAllowance(organizationId);

  const s = await db.story.create({
    data: {
      organizationId,
      brandId: input.brandId ?? null,
      createdById: principal.userId,
      title: workingTitle(input.idea),
      idea: input.idea,
      genres: input.genres,
      structure: input.structure,
      techniques: input.techniques,
      controls: input.controls as unknown as Prisma.InputJsonValue,
      format: input.format,
      language: input.language,
      characterIds: input.characterIds,
      status: "DIRECTIONS",
    },
  });
  await enqueue("story.directions", { storyId: s.id }, { organizationId, dedupeKey: `story.directions:${s.id}:0`, maxAttempts: 2 });
  await auditAs(principal, "CREATE", "Story", s.id, { format: input.format, genres: input.genres }, request);
  return storyView(s);
}

/** Asks for a fresh set of directions (the idea and settings may be changed at the same time). */
export async function redoDirections(principal: Principal, id: string, raw: unknown, request?: Request): Promise<StoryView> {
  const s = await owned(principal, id);
  if (s.status === "DIRECTIONS" || s.status === "DEVELOPING") throw new ApiError(409, "CONFLICT", "The story is being written right now. Wait for it to finish.");
  const patch = storyInputSchema.partial().parse(raw ?? {});
  const merged = storyInputSchema.parse({ ...inputOf(s), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) });
  await assertAiAllowance(s.organizationId);
  const updated = await db.story.update({
    where: { id: s.id },
    data: {
      idea: merged.idea,
      genres: merged.genres,
      structure: merged.structure,
      techniques: merged.techniques,
      controls: merged.controls as unknown as Prisma.InputJsonValue,
      format: merged.format,
      language: merged.language,
      status: "DIRECTIONS",
      error: null,
    },
  });
  await enqueue("story.directions", { storyId: s.id }, { organizationId: s.organizationId, dedupeKey: `story.directions:${s.id}:${Date.now()}`, maxAttempts: 2 });
  await auditAs(principal, "UPDATE", "Story", s.id, { directions: "again" }, request);
  return storyView(updated);
}

const chooseSchema = z.object({ index: z.coerce.number().int().min(0).max(9), note: z.string().trim().max(1000).nullable().optional() });

export async function chooseDirection(principal: Principal, id: string, raw: unknown, request?: Request): Promise<StoryView> {
  const s = await owned(principal, id);
  const { index, note } = chooseSchema.parse(raw);
  if (s.status !== "CHOOSING" && s.status !== "READY" && s.status !== "FAILED") throw new ApiError(409, "CONFLICT", "The story is being written right now. Wait for it to finish.");
  const directions = Array.isArray(s.directions) ? (s.directions as unknown[]) : [];
  if (!directions[index]) throw new ApiError(422, "VALIDATION_FAILED", "Pick one of the directions shown.");
  await assertAiAllowance(s.organizationId);
  const updated = await db.story.update({ where: { id: s.id }, data: { chosen: index, chosenNote: note?.trim() || null, status: "DEVELOPING", error: null } });
  await enqueue("story.develop", { storyId: s.id }, { organizationId: s.organizationId, dedupeKey: `story.develop:${s.id}:${Date.now()}`, maxAttempts: 2 });
  await auditAs(principal, "UPDATE", "Story", s.id, { chosen: index }, request);
  return storyView(updated);
}

export async function archiveStory(principal: Principal, id: string, request?: Request): Promise<void> {
  const s = await owned(principal, id);
  await db.story.update({ where: { id: s.id }, data: { archivedAt: new Date() } });
  await auditAs(principal, "ARCHIVE", "Story", s.id, {}, request);
}

/** Brings an archived story back to the Stories list. */
export async function restoreStory(principal: Principal, id: string, request?: Request): Promise<void> {
  const s = await db.story.findFirst({ where: { id, organizationId: orgIdOf(principal), archivedAt: { not: null } }, select: { id: true } });
  if (!s) throw new ApiError(404, "NOT_FOUND", "No archived story with that id.");
  await db.story.update({ where: { id: s.id }, data: { archivedAt: null } });
  await auditAs(principal, "UPDATE", "Story", s.id, { restored: true }, request);
}

/** Files a story under one of the team's brands (null takes it off any brand). */
export async function setStoryBrand(principal: Principal, id: string, brandId: string | null, request?: Request): Promise<StoryView> {
  const s = await owned(principal, id);
  if (brandId) {
    const b = await db.brand.findFirst({ where: { id: brandId, organizationId: s.organizationId, status: "ACTIVE" }, select: { id: true } });
    if (!b) throw new ApiError(422, "VALIDATION_FAILED", "That brand is not one of this team's brands.");
  }
  const updated = await db.story.update({ where: { id: s.id }, data: { brandId } });
  await auditAs(principal, "UPDATE", "Story", s.id, { brandId }, request);
  return storyView(updated);
}

export async function renameStory(principal: Principal, id: string, title: string): Promise<StoryView> {
  const s = await owned(principal, id);
  const t = title.trim().slice(0, 120);
  if (t.length < 2) throw new ApiError(422, "VALIDATION_FAILED", "Give the story a title.");
  return storyView(await db.story.update({ where: { id: s.id }, data: { title: t } }));
}

// ── the screenplay ──────────────────────────────────────────────────────

/** Whether a screenplay pass is queued or running for the story, or the last one gave up. */
async function screenplayState(storyId: string): Promise<"writing" | "failed" | null> {
  const rows = await db.$queryRaw<Array<{ status: string }>>`select status from "Job" where type = 'story.screenplay' and payload->>'storyId' = ${storyId} order by "createdAt" desc limit 1`;
  const st = rows[0]?.status;
  return st === "QUEUED" || st === "RUNNING" ? "writing" : st === "DEAD" ? "failed" : null;
}

/** Queues the screenplay pass: every scene's conversation, voice-over, length, transition and wardrobe. */
export async function queueScreenplay(storyId: string, organizationId: string): Promise<void> {
  if ((await screenplayState(storyId)) === "writing") return;
  await enqueue("story.screenplay", { storyId }, { organizationId, dedupeKey: `story.screenplay:${storyId}:${Date.now()}`, maxAttempts: 2 });
}

/** "Write the conversations" on a story. Uses the AI writing allowance; no credits. */
export async function startScreenplay(principal: Principal, storyId: string, request?: Request): Promise<StoryView> {
  const s = await owned(principal, storyId);
  if (s.status !== "READY") throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  await assertAiAllowance(s.organizationId);
  await queueScreenplay(s.id, s.organizationId);
  await auditAs(principal, "AI_GENERATE", "Story", s.id, { screenplay: true }, request);
  return storyView(s);
}

/** The worker's step: writes the screenplay and saves it into the story's scenes and cast. */
export async function runScreenplay(storyId: string): Promise<void> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  if (!s || s.status !== "READY" || s.archivedAt) return;
  const book = s.book as unknown as BookMeta | null;
  const rows = await db.storyScene.findMany({ where: { storyId: s.id }, orderBy: { position: "asc" } });
  if (!book || rows.length === 0) return;
  const scenes = rows.map(sceneOf);
  const controls = storyControlsSchema.parse(s.controls ?? {});
  const r = await generateForOrganization(s.organizationId, screenplayInput(book, scenes, { culture: controls.culture }), {
    feature: "story_screenplay",
    system: screenplaySystem(s.language),
    maxTokens: 12000,
    thinking: false,
    modelFor: { nvidia: STORY_TEXT_MODEL },
    providerTimeoutMs: SCREENPLAY_TIMEOUT_MS,
    brandId: s.brandId,
  });
  const answer = parseScreenplay(r.text);
  if (!answer) {
    console.warn(`[stories] unusable screenplay for ${s.id} from ${r.model}: ${r.text.replace(/\s+/g, " ").slice(0, 300)}`);
    throw new Error("UNUSABLE_ANSWER");
  }
  const next = applyScreenplay(book.characters, scenes, answer);
  // The story may have been read again meanwhile: write only onto the same scenes.
  const now = await db.storyScene.findMany({ where: { storyId: s.id }, orderBy: { position: "asc" }, select: { id: true } });
  if (now.length !== rows.length || now.some((x, i) => x.id !== rows[i]!.id)) return;
  for (const [i, row] of rows.entries()) await saveScene(row, next.scenes[i]!);
  await db.story.update({ where: { id: s.id }, data: { book: { ...book, characters: next.characters } as unknown as Prisma.InputJsonValue, updatedAt: new Date() } });
}

// ── the worker ──────────────────────────────────────────────────────────

/** What the person reads when writing could not finish; the technical cause is in the worker log. */
function failureText(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "AiNotConfiguredError") return "Story writing is not switched on for this platform yet. Ask the platform admin to set up an AI provider.";
  if (name === "LimitReachedError" || (error instanceof Error && /allowance|limit/i.test(error.message))) return "This month's AI writing allowance is used up. It starts again on the 1st, or upgrade your plan.";
  if (name === "AiRefusedError") return "The writer declined this idea. Reword it and try again.";
  return "The writer did not finish in time. Try again; it usually works on the second go.";
}

const isRetryable = (e: unknown) => e instanceof Error && (e.name === "AiUnavailableError" || e.name === "AiProviderError" || e.message === "UNUSABLE_ANSWER");

export async function runDirections(storyId: string, finalAttempt: boolean): Promise<void> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  if (!s || s.status !== "DIRECTIONS" || s.archivedAt) return;
  const input = inputOf(s);
  try {
    const ctx = await contextFor(s);
    const r = await generateForOrganization(s.organizationId, directionsInput(input, ctx), {
      feature: "story_directions",
      system: directionsSystem(input),
      maxTokens: 6000,
      thinking: false,
      providerTimeoutMs: DIRECTIONS_TIMEOUT_MS,
      brandId: s.brandId,
    });
    const directions = parseDirections(r.text);
    if (!directions) {
      console.warn(`[stories] unusable directions for ${s.id} from ${r.model} (${r.text.length} chars): ${r.text.replace(/\s+/g, " ").slice(0, 300)}`);
      throw new Error("UNUSABLE_ANSWER");
    }
    await db.story.updateMany({ where: { id: s.id, status: "DIRECTIONS" }, data: { status: "CHOOSING", directions: directions as unknown as Prisma.InputJsonValue, error: null } });
  } catch (error) {
    if (isRetryable(error) && !finalAttempt) throw error;
    console.error(`[stories] directions failed for ${s.id}`, error);
    await db.story.updateMany({ where: { id: s.id, status: "DIRECTIONS" }, data: { status: "FAILED", error: failureText(error) } });
  }
}

export async function runDevelop(storyId: string, finalAttempt: boolean): Promise<void> {
  const s = await db.story.findUnique({ where: { id: storyId } });
  if (!s || s.status !== "DEVELOPING" || s.archivedAt) return;
  const directions = Array.isArray(s.directions) ? (s.directions as unknown as StoryDirection[]) : [];
  const direction = s.chosen !== null ? directions[s.chosen] : undefined;
  if (!direction) {
    await db.story.update({ where: { id: s.id }, data: { status: "FAILED", error: "Pick a direction first." } });
    return;
  }
  const input = inputOf(s);
  try {
    const ctx = await contextFor(s);
    const r = await generateForOrganization(s.organizationId, developInput(input, direction, s.chosenNote, ctx), {
      feature: "story_develop",
      system: developSystem(input),
      maxTokens: 14000,
      thinking: false,
      providerTimeoutMs: DEVELOP_TIMEOUT_MS,
      brandId: s.brandId,
    });
    const book = parseBook(r.text, s.format);
    if (!book) {
      console.warn(`[stories] unusable storybook for ${s.id} from ${r.model} (${r.text.length} chars): ${r.text.replace(/\s+/g, " ").slice(0, 300)}`);
      throw new Error("UNUSABLE_ANSWER");
    }
    const { scenes, ...meta } = book;
    await db.$transaction(async (tx) => {
      // Only the run that still finds the story developing writes it.
      const won = await tx.story.updateMany({
        where: { id: s.id, status: "DEVELOPING" },
        data: { status: "READY", title: meta.title.slice(0, 120), book: meta as unknown as Prisma.InputJsonValue, error: null },
      });
      if (won.count !== 1) return;
      await tx.storyScene.deleteMany({ where: { storyId: s.id } });
      await tx.storyScene.createMany({
        data: scenes.map((sc, i) => ({ storyId: s.id, organizationId: s.organizationId, position: i + 1, data: sc as unknown as Prisma.InputJsonValue })),
      });
    });
  } catch (error) {
    if (isRetryable(error) && !finalAttempt) throw error;
    console.error(`[stories] develop failed for ${s.id}`, error);
    await db.story.updateMany({ where: { id: s.id, status: "DEVELOPING" }, data: { status: "FAILED", error: failureText(error) } });
  }
}

// ── editing ─────────────────────────────────────────────────────────────

async function ownedScene(principal: Principal, storyId: string, sceneId: string) {
  const s = await owned(principal, storyId);
  if (s.status !== "READY") throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  const row = await db.storyScene.findFirst({ where: { id: sceneId, storyId: s.id } });
  if (!row) throw new ApiError(404, "NOT_FOUND", "Scene not found.");
  return { story: s, row };
}

/** A scene whose quote was never generated loses it when edited, so the next production follows the edit. */
async function saveScene(row: SceneRow, scene: StoryScene) {
  let quoteMessageId = row.quoteMessageId;
  if (quoteMessageId) {
    const q = await db.studioMessage.findUnique({ where: { id: quoteMessageId }, select: { assetId: true } });
    if (!q?.assetId) quoteMessageId = null;
  }
  await db.storyScene.update({ where: { id: row.id }, data: { data: scene as unknown as Prisma.InputJsonValue, quoteMessageId } });
}

export async function updateScene(principal: Principal, storyId: string, sceneId: string, raw: unknown): Promise<StoryView> {
  const { story, row } = await ownedScene(principal, storyId, sceneId);
  const patch = sceneSchema.partial().parse(raw);
  const scene = sceneSchema.parse({ ...sceneOf(row), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) });
  await saveScene(row, { ...scene, seconds: Math.min(30, Math.max(4, Math.round(scene.seconds))) });
  return storyView(await db.story.update({ where: { id: story.id }, data: { updatedAt: new Date() } }));
}

/** The writer rewrites one scene as asked. Quick enough to answer in the request. */
export async function rewriteScene(principal: Principal, storyId: string, sceneId: string, change: string): Promise<StoryView> {
  const { story, row } = await ownedScene(principal, storyId, sceneId);
  const ask = change.trim();
  if (ask.length < 3) throw new ApiError(422, "VALIDATION_FAILED", "Say what to change in the scene.");
  const book = story.book as unknown as BookMeta | null;
  if (!book) throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  const input = inputOf(story);
  const r = await generateAi(sceneRewriteInput(book, sceneOf(row), row.position, ask.slice(0, 1000)), {
    feature: "story_scene",
    system: sceneRewriteSystem(input),
    maxTokens: 4000,
    thinking: false,
    providerTimeoutMs: REWRITE_TIMEOUT_MS,
    brandId: story.brandId,
  }, principal);
  const scene = parseSceneRewrite(r.text);
  if (!scene) throw new ApiError(502, "AI_REFUSED", "The writer's answer could not be used. Try again, or say the change in other words.");
  await saveScene(row, scene);
  return storyView(await db.story.update({ where: { id: story.id }, data: { updatedAt: new Date() } }));
}

/** Keeps a story character in the team's character library, so later ads and stories can reuse the same person. */
export async function saveStoryCharacter(principal: Principal, storyId: string, index: number, request?: Request): Promise<{ id: string; name: string }> {
  const story = await owned(principal, storyId);
  const book = story.book as unknown as BookMeta | null;
  const ch: StoryCharacter | undefined = book?.characters?.[index];
  if (!ch) throw new ApiError(404, "NOT_FOUND", "Character not found in this story.");
  const created = await libraryCharacterFor(principal, story, ch, request);
  await db.story.update({ where: { id: story.id }, data: { characterIds: [...new Set([...story.characterIds, created.id])].slice(0, MAX_STORY_CAST) } });
  return { id: created.id, name: ch.name };
}

/** A story can draw on up to this many library characters (a book has at most 8). */
export const MAX_STORY_CAST = 8;

/** The library character for one of the book's characters: the team's own of that name, or a new one. */
async function libraryCharacterFor(principal: Principal, story: Pick<Story, "id" | "organizationId" | "brandId" | "characterIds">, ch: StoryCharacter, request?: Request): Promise<{ id: string }> {
  const same = await db.character.findMany({
    where: { organizationId: story.organizationId, archivedAt: null, name: { equals: ch.name.trim(), mode: "insensitive" } },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const inStory = same.find((c) => story.characterIds.includes(c.id));
  if (inStory ?? same[0]) return (inStory ?? same[0])!;
  const description = [ch.look, ch.role && `Role: ${ch.role}`, ch.voice && `Voice: ${ch.voice}`].filter(Boolean).join(". ").slice(0, 600);
  return createCharacter(principal, characterSchema.parse({ name: ch.name.slice(0, 80).padEnd(2, "."), description, brandId: story.brandId }), request);
}

/**
 * "Bring the cast to life": every character in the book is kept in the team's character library
 * (an existing one of the same name is used), and each without a picture gets a portrait in the
 * story's picture style. Scenes are then drawn from those portraits, so faces stay the same in
 * every scene and edition. Portraits are charged like any picture; the total is checked first.
 */
export async function bringCastToLife(principal: Principal, storyId: string, request?: Request): Promise<BatchResult> {
  const story = await owned(principal, storyId);
  const book = story.book as unknown as BookMeta | null;
  if (story.status !== "READY" || !book?.characters?.length) throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  const ids: string[] = [];
  for (const ch of book.characters) ids.push((await libraryCharacterFor(principal, { ...story, characterIds: [...story.characterIds, ...ids] }, ch, request)).id);
  const characterIds = [...new Set([...ids, ...story.characterIds])].slice(0, MAX_STORY_CAST);
  const saved = await db.story.update({ where: { id: story.id }, data: { characterIds } });

  const cast = await castOf(saved);
  const todo = cast.filter((c) => c.characterId && !c.picture && !c.drawing);
  if (todo.length === 0) return { story: await storyView(saved), started: 0, note: cast.every((c) => c.picture) ? "Every character already has a portrait." : null };
  const controls = storyControlsSchema.parse(story.controls ?? {});
  const style = await styleReferences(controls.pictureStyle);
  const w = await wallet(story.organizationId);
  const each = (await picturePlan(story, style)).credits;
  if (!w.unmetered && w.credits < each * todo.length) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", `Drawing ${todo.length} portrait${todo.length === 1 ? "" : "s"} needs ${each * todo.length} credits; you have ${w.credits}. Top up to continue.`, { needed: each * todo.length, balance: w.credits });
  }
  let started = 0;
  let note: string | null = null;
  for (const c of todo) {
    const ch = book.characters[c.index]!;
    try {
      await drawPortrait(principal, story, c.characterId!, ch, controls, style);
      await auditAs(principal, "AI_GENERATE", "Character", c.characterId!, { portrait: true, story: story.id, pictureStyle: controls.pictureStyle }, request);
      started++;
    } catch (e) {
      note = batchStop(e, started, todo.length - started, started === 1 ? "portrait" : "portraits");
      if (!note) throw e;
      break;
    }
  }
  return { story: await getStory(principal, storyId), started, note };
}

/**
 * One character's portrait, drawn from the style's reference pictures so it matches the story's
 * look; kept with the character when it is done (src/server/picture-attach.ts).
 */
async function drawPortrait(principal: Principal, story: Story, characterId: string, ch: StoryCharacter, controls: StoryControls, style: StoredAttachment[]) {
  const book = story.book as unknown as BookMeta;
  const plan = await picturePlan(story, style);
  const fit = withStyle([], style, plan.room);
  const prompt = characterPortraitPrompt(book, ch, { culture: controls.culture, pictureStyle: controls.pictureStyle, styleReferences: fit.style });
  await requestGeneration({
    organizationId: story.organizationId,
    userId: principal.userId,
    mode: plan.mode,
    prompt,
    userPrompt: `Portrait of ${ch.name} for "${book.title}"`.slice(0, 2000),
    aspectRatio: "3:4",
    brandId: story.brandId,
    modelKey: plan.modelKey,
    choices: { language: story.language as StudioChoices["language"] },
    context: { characterIds: [characterId], brandId: story.brandId },
    attachments: fit.refs,
    purpose: "character",
    attachTo: { kind: "character", id: characterId },
  });
}

/** Film stills or comic panels: how this story's scenes and portraits are drawn from now on. */
export async function setPictureStyle(principal: Principal, storyId: string, style: PictureStyle): Promise<StoryView> {
  const story = await owned(principal, storyId);
  const controls = storyControlsSchema.parse(story.controls ?? {});
  const saved = await db.story.update({ where: { id: story.id }, data: { controls: { ...controls, pictureStyle: style } } });
  return storyView(saved);
}

// ── production ──────────────────────────────────────────────────────────

/**
 * Turns a scene into a priced quote in the story's Studio project: a script
 * message the director follows word for word, then the quote. Nothing is
 * charged here; Generate on the quote spends the credits it shows. Asking
 * again returns the same quote until it is generated (or the scene edited).
 */
export async function produceScene(principal: Principal, storyId: string, sceneId: string, opts: { again?: boolean; fromPicture?: boolean } = {}): Promise<{ story: StoryView; quoteMessageId: string }> {
  const { story, row } = await ownedScene(principal, storyId, sceneId);
  // The scene's finished picture is the clip's first frame unless the person turned that off.
  const picture = opts.fromPicture === false ? null : await finishedPicture(story, row.id);
  if (row.quoteMessageId && !opts.again) {
    const q = await db.studioMessage.findUnique({ where: { id: row.quoteMessageId }, select: { id: true, assetId: true } });
    if (q && !q.assetId) {
      await startQuoteFrom(story.organizationId, q.id, picture?.id ?? null);
      return { story: await storyView(story), quoteMessageId: q.id };
    }
  }
  const organizationId = story.organizationId;
  const book = story.book as unknown as BookMeta | null;
  const scene = sceneOf(row);
  const format = formatOf(story.format);

  let threadId = story.threadId;
  if (threadId) {
    const t = await db.studioThread.findFirst({ where: { id: threadId, organizationId, archivedAt: null }, select: { id: true } });
    if (!t) threadId = null;
  }
  if (!threadId) {
    threadId = (await createThread(organizationId, principal.userId, `Story: ${story.title}`.slice(0, 120))).id;
    await db.story.update({ where: { id: story.id }, data: { threadId } });
  }

  const script = sceneToScript(scene, book?.characters ?? []);
  // Who is in this scene (not the story's first three): their names and library notes go with the clip.
  const cast = await castWithPictures(story, scene);
  const sceneCastIds = cast.length ? cast.map((c) => c.id) : await sceneCharacterIds(story, scene);
  const choices: StudioChoices = { language: story.language as StudioChoices["language"], platform: format.aspectRatio === "9:16" ? "tiktok" : format.aspectRatio === "1:1" ? "square" : "youtube" };
  const meta: ScriptMeta = {
    prompt: `${story.title}, scene ${row.position}: ${scene.summary || scene.title}`.slice(0, 2000),
    seconds: scene.seconds,
    aspectRatio: format.aspectRatio,
    templateId: null,
    characterIds: sceneCastIds.slice(0, 3),
    campaignId: null,
    brandId: story.brandId,
    productId: null,
    choices,
    script,
  };
  await db.studioMessage.create({ data: { threadId, organizationId, role: "USER", kind: "TEXT", body: `Scene ${row.position}: ${scene.title}`.slice(0, 4000) } });
  const scriptMessage = await db.studioMessage.create({
    data: { threadId, organizationId, role: "ASSISTANT", kind: "SCRIPT", body: scriptText(script), meta: meta as unknown as Prisma.InputJsonValue },
  });
  const quote = await quoteFromScript(organizationId, scriptMessage.id);
  if (picture) await startQuoteFrom(organizationId, quote.id, picture.id);
  else {
    // No picture to start from: the cast's pictures and the story's theme picture go as references,
    // so the faces, clothes and look match the scene pictures.
    const theme = (await themeOf(story)).ready;
    const files = [
      ...cast.flatMap((c) => c.images.slice(0, 1).map((i) => ({ storageKey: i.storageKey, mimeType: i.mimeType, name: c.name }))),
      ...(theme?.storageKey ? [{ storageKey: theme.storageKey, mimeType: theme.mimeType ?? "image/png", name: "Story theme picture" }] : []),
    ];
    if (files.length) await referenceQuote(organizationId, quote.id, files);
  }
  await db.storyScene.update({ where: { id: row.id }, data: { quoteMessageId: quote.id } });
  // Read again: the Studio project may have been created just now.
  return { story: await storyView(await db.story.findUniqueOrThrow({ where: { id: story.id } })), quoteMessageId: quote.id };
}

// ── scene pictures ──────────────────────────────────────────────────────

/** The story's library characters named in the scene, pictures or not (all of them when it names none). */
async function sceneCharacterIds(story: Pick<Story, "organizationId" | "characterIds">, scene: Pick<StoryScene, "characters">): Promise<string[]> {
  if (!story.characterIds.length) return [];
  const library = await db.character.findMany({ where: { id: { in: story.characterIds }, organizationId: story.organizationId, archivedAt: null }, select: { id: true, name: true } });
  return referencedCharacters(library, scene).map((c) => c.id);
}

/** The scene's newest finished picture, if any. */
async function finishedPicture(story: Pick<Story, "id" | "organizationId">, sceneId: string) {
  const rows = await db.generatedAsset.findMany({
    where: { organizationId: story.organizationId, mediaType: "IMAGE", status: "READY", archivedAt: null, metadata: { path: ["attachTo", "storyId"], equals: story.id } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, metadata: true },
  });
  return rows.find((r) => (r.metadata as { attachTo?: { id?: string } } | null)?.attachTo?.id === sceneId) ?? null;
}

/**
 * How a scene's picture is made: from the cast's library pictures when there are any and a model that
 * works from pictures is on (faces stay the same), otherwise from words. Credits on that model.
 */
async function picturePlan(story: Pick<Story, "organizationId">, refs: StoredAttachment[]): Promise<{ mode: GenerationMode; modelKey: string; refs: StoredAttachment[]; room: number; credits: number }> {
  let mode: GenerationMode = "image";
  if (refs.length && (await modelsForMode("image-edit")).length > 0) mode = "image-edit";
  const model = await resolveModel(mode, null);
  // How many reference pictures the model takes (none when it draws from words only).
  const room = mode === "image-edit" ? (FAMILIES[model.family].refs?.images ?? 1) : 0;
  void story;
  return { mode, modelKey: model.key, refs: refs.slice(0, room), room, credits: creditsFor(await getPricing(), mode, undefined, model) };
}

/** The scene's own picture from the storybook it was read from, if it has one. */
async function bookPictureOf(story: Pick<Story, "id" | "organizationId">, sceneId: string): Promise<StoredAttachment | null> {
  const rows = await db.generatedAsset.findMany({
    where: { organizationId: story.organizationId, mediaType: "IMAGE", status: "READY", archivedAt: null, storageKey: { not: null }, metadata: { path: ["attachTo", "id"], equals: sceneId } },
    orderBy: { createdAt: "asc" },
    take: 20,
    select: { storageKey: true, mimeType: true, metadata: true },
  });
  const own = rows.find((r) => metaOf(r.metadata).source === "storybook-import" && metaOf(r.metadata).attachTo?.storyId === story.id);
  return own ? themeAttachment(own) : null;
}

// ── the theme picture ────────────────────────────────────────────────

const metaOf = (m: unknown) => (m ?? {}) as { attachTo?: { kind?: string; id?: string; storyId?: string; thenScenes?: string[] }; source?: string };

/**
 * The story's theme picture, which every scene picture is drawn to match: the newest one made for
 * the story ("made"), else, for a storybook that was read in, the book's own first picture ("book").
 * `ready` is the finished one the scenes use; `latest` is what the page shows (it may be drawing).
 */
type ThemeRow = { id: string; status: string; storageKey: string | null; mimeType: string | null; metadata: unknown };
function themeFrom(rows: ThemeRow[], positionOf: (sceneId: string) => number) {
  const made = rows.filter((r) => metaOf(r.metadata).attachTo?.kind === "story");
  if (made.length) return { latest: made[0]!, ready: made.find((r) => r.status === "READY" && r.storageKey) ?? null, source: "made" as const };
  const fromBook = rows
    .filter((r) => r.status === "READY" && r.storageKey && metaOf(r.metadata).source === "storybook-import")
    .sort((a, b) => positionOf(metaOf(a.metadata).attachTo?.id ?? "") - positionOf(metaOf(b.metadata).attachTo?.id ?? ""));
  return fromBook.length ? { latest: fromBook[0]!, ready: fromBook[0]!, source: "book" as const } : { latest: null, ready: null, source: null };
}

async function themeOf(s: Pick<Story, "id" | "organizationId">) {
  const [rows, scenes] = await Promise.all([
    db.generatedAsset.findMany({
      where: { organizationId: s.organizationId, mediaType: "IMAGE", archivedAt: null, metadata: { path: ["attachTo", "storyId"], equals: s.id } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.storyScene.findMany({ where: { storyId: s.id }, select: { id: true, position: true } }),
  ]);
  const order = new Map(scenes.map((x) => [x.id, x.position]));
  return themeFrom(rows, (id) => order.get(id) ?? 1e9);
}

const themeAttachment = (a: { storageKey: string | null; mimeType: string | null }): StoredAttachment => ({ key: a.storageKey!, mimeType: a.mimeType ?? "image/png", kind: "IMAGE" });

/** The story's library characters who are in a scene (all of them for the theme picture), with their pictures. */
async function castWithPictures(story: Pick<Story, "organizationId" | "characterIds">, scene: Pick<StoryScene, "characters"> | null) {
  const library = story.characterIds.length
    ? await db.character.findMany({
        where: { id: { in: story.characterIds }, organizationId: story.organizationId, archivedAt: null },
        include: { images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 2, select: { storageKey: true, mimeType: true } } },
      })
    : [];
  const withPictures = library.filter((c) => c.images.length > 0);
  return scene ? referencedCharacters(withPictures, scene) : withPictures;
}

const facesOf = (cast: Awaited<ReturnType<typeof castWithPictures>>): StoredAttachment[] =>
  cast.flatMap((c) => c.images.slice(0, 1).map((i) => ({ key: i.storageKey, mimeType: i.mimeType, kind: "IMAGE" as const })));

/**
 * Draws the story's theme picture: its key art, from the whole cast (their library pictures as
 * references), setting and look. Charged like any picture. The scenes in thenScenes are drawn from
 * it as soon as it finishes (runAfterTheme).
 */
async function drawTheme(story: Story, userId: string, thenScenes: string[]) {
  const book = story.book as unknown as BookMeta;
  const cast = await castWithPictures(story, null);
  const controls = storyControlsSchema.parse(story.controls ?? {});
  // The cast's faces, then the style's pictures, so the key art (and every scene drawn from it) has the look.
  const faces = facesOf(cast);
  const style = await styleReferences(controls.pictureStyle);
  const plan = await picturePlan(story, [...faces, ...style]);
  const fit = withStyle(faces, style, plan.room);
  await requestGeneration({
    organizationId: story.organizationId,
    userId,
    mode: plan.mode,
    prompt: themePicturePrompt(book, {
      genre: story.genres[0] ? (byKey(GENRES, story.genres[0])?.label ?? null) : null,
      culture: controls.culture,
      referenced: cast.slice(0, fit.faces).map((c) => c.name),
      pictureStyle: controls.pictureStyle,
      styleReferences: fit.style,
    }),
    userPrompt: `Theme picture: ${book.title}`.slice(0, 2000),
    aspectRatio: formatOf(story.format).aspectRatio,
    brandId: story.brandId,
    modelKey: plan.modelKey,
    // The words are built from the whole storybook (cast, outfits, theme, style): sent as they are, never rewritten.
    choices: { language: story.language as StudioChoices["language"], exact: true },
    context: { characterIds: cast.map((c) => c.id), brandId: story.brandId },
    attachments: fit.refs,
    attachTo: { kind: "story", id: story.id, storyId: story.id, thenScenes: thenScenes.slice(0, 60) },
  });
  return plan.credits;
}

/** Adds scenes to those a theme picture that is being drawn will draw when it finishes. */
async function waitForTheme(themeId: string, sceneIds: string[]) {
  const a = await db.generatedAsset.findUnique({ where: { id: themeId }, select: { metadata: true } });
  const m = metaOf(a?.metadata);
  const thenScenes = [...new Set([...(m.attachTo?.thenScenes ?? []), ...sceneIds])].slice(0, 60);
  await db.generatedAsset.update({ where: { id: themeId }, data: { metadata: { ...((a?.metadata ?? {}) as Prisma.JsonObject), attachTo: { ...m.attachTo, thenScenes } } as Prisma.InputJsonObject } });
}

const isDrawing = (status: string | undefined) => status === "GENERATING" || status === "DRAFT";

/** "Draw the theme picture" (or draw it again). The scenes already drawn stay as they are. */
export async function createThemePicture(principal: Principal, storyId: string, request?: Request): Promise<StoryView> {
  const story = await owned(principal, storyId);
  if (story.status !== "READY" || !story.book) throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  const theme = await themeOf(story);
  if (isDrawing(theme.latest?.status)) throw new ApiError(409, "CONFLICT", "The theme picture is being drawn.");
  const credits = await drawTheme(story, principal.userId, []);
  await auditAs(principal, "AI_GENERATE", "Story", story.id, { themePicture: true, credits }, request);
  return storyView(await db.story.update({ where: { id: story.id }, data: { updatedAt: new Date() } }));
}

/**
 * One scene's picture, drawn to match the theme picture (sent last, after as many of the cast's
 * faces as fit) when a model that works from pictures is on. The scene keeps it, and its clip
 * starts from it.
 */
async function drawScene(story: Story, row: SceneRow, userId: string, theme: { storageKey: string | null; mimeType: string | null } | null) {
  const book = story.book as unknown as BookMeta;
  const scene = sceneOf(row);
  const cast = await castWithPictures(story, scene);
  const faces = facesOf(cast);
  // In order: the scene as the book draws it, the cast's faces, the story's theme picture.
  const own = await bookPictureOf(story, row.id);
  const themeRef = theme ? themeAttachment(theme) : null;
  const plan = await picturePlan(story, [...(own ? [own] : []), ...faces, ...(themeRef ? [themeRef] : [])]);
  const fit = fitReferences(own, faces, themeRef, plan.room);
  const refs = fit.refs;
  const controls = storyControlsSchema.parse(story.controls ?? {});
  const prompt = scenePicturePrompt(book, scene, row.position, {
    genre: story.genres[0] ? (byKey(GENRES, story.genres[0])?.label ?? null) : null,
    culture: controls.culture,
    referenced: cast.slice(0, fit.faces).map((c) => c.name),
    pictureStyle: controls.pictureStyle,
    theme: fit.theme,
    bookPicture: fit.book,
  });
  await requestGeneration({
    organizationId: story.organizationId,
    userId,
    mode: plan.mode,
    prompt,
    userPrompt: `Scene ${row.position}: ${scene.title}. ${scene.visual}`.slice(0, 2000),
    aspectRatio: formatOf(story.format).aspectRatio,
    brandId: story.brandId,
    modelKey: plan.modelKey,
    // Sent as built: the rewriter only sees a one-line summary and would drop the cast, outfits and theme.
    choices: { language: story.language as StudioChoices["language"], exact: true },
    context: { characterIds: cast.map((c) => c.id), brandId: story.brandId },
    attachments: refs,
    attachTo: { kind: "scene", id: row.id, storyId: story.id },
  });
  return { credits: plan.credits, references: refs.length, theme: fit.theme, bookPicture: fit.book };
}

/**
 * Makes sure the scenes are drawn from a theme picture: when the story has none finished, it is
 * drawn first (or the one being drawn is waited for) and these scenes follow it. Returns the
 * finished theme picture, or null when the scenes now wait for it.
 */
async function themeFirst(principal: Principal, story: Story, sceneIds: string[], request?: Request) {
  const theme = await themeOf(story);
  if (theme.ready) return theme.ready;
  if (theme.latest && isDrawing(theme.latest.status)) await waitForTheme(theme.latest.id, sceneIds);
  else {
    const credits = await drawTheme(story, principal.userId, sceneIds);
    await auditAs(principal, "AI_GENERATE", "Story", story.id, { themePicture: true, credits, thenScenes: sceneIds.length }, request);
  }
  return null;
}

/**
 * "Create picture" on a scene: drawn to match the story's theme picture. A story with no theme
 * picture yet draws that first, and this scene right after it.
 */
export async function createScenePicture(principal: Principal, storyId: string, sceneId: string, request?: Request): Promise<StoryView> {
  const { story, row } = await ownedScene(principal, storyId, sceneId);
  if (!story.book) throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  const theme = await themeFirst(principal, story, [row.id], request);
  if (theme) {
    const r = await drawScene(story, row, principal.userId, theme);
    await auditAs(principal, "AI_GENERATE", "Story", story.id, { scenePicture: row.position, ...r }, request);
  }
  return storyView(await db.story.update({ where: { id: story.id }, data: { updatedAt: new Date() } }));
}

/**
 * The worker's step once a theme picture finishes: the scenes that waited for it are drawn from it,
 * each charged as it starts. When the plan's limit on pictures at once is reached, the rest wait a
 * minute and try again; when the credits run out, the rest are left for the person to draw.
 */
export async function runAfterTheme(assetId: string, sceneIds?: string[]): Promise<void> {
  const theme = await db.generatedAsset.findUnique({ where: { id: assetId } });
  const m = metaOf(theme?.metadata);
  if (!theme || theme.status !== "READY" || !theme.storageKey || m.attachTo?.kind !== "story" || !m.attachTo.storyId) return;
  const story = await db.story.findFirst({ where: { id: m.attachTo.storyId, organizationId: theme.organizationId, archivedAt: null } });
  if (!story || story.status !== "READY" || !story.book) return;
  const todo = sceneIds ?? m.attachTo.thenScenes ?? [];
  if (!todo.length) return;
  const rows = new Map((await db.storyScene.findMany({ where: { storyId: story.id, id: { in: todo } } })).map((r) => [r.id, r]));
  // A scene already drawn (or being drawn) since the theme picture was asked for is left alone;
  // older pictures are the ones a redraw replaces.
  const busy = await db.generatedAsset.findMany({
    where: { organizationId: story.organizationId, mediaType: "IMAGE", archivedAt: null, OR: [{ status: { in: ["DRAFT", "GENERATING"] } }, { status: "READY", createdAt: { gt: theme.createdAt } }], metadata: { path: ["attachTo", "storyId"], equals: story.id } },
    select: { metadata: true },
  });
  const drawing = new Set(busy.map((a) => metaOf(a.metadata).attachTo?.id));
  for (const [i, id] of todo.entries()) {
    const row = rows.get(id);
    if (!row || drawing.has(id)) continue;
    try {
      await drawScene(story, row, theme.createdById, theme);
    } catch (e) {
      if (e instanceof ApiError && (e.code === "PARALLEL_LIMIT" || e.status === 429)) {
        await enqueue(
          "story.after-theme",
          { assetId, sceneIds: todo.slice(i) },
          { organizationId: story.organizationId, dedupeKey: `story.after-theme:${assetId}:${Date.now()}`, runAt: new Date(Date.now() + 60_000), maxAttempts: 3 },
        );
        return;
      }
      if (e instanceof ApiError && e.code === "INSUFFICIENT_CREDITS") {
        console.warn(`[stories] ${story.id}: the credits ran out after the theme picture; ${todo.length - i} scenes left to draw`);
        return;
      }
      throw e;
    }
  }
}

// ── the whole story at once ─────────────────────────────────────────────

export interface BatchResult {
  story: StoryView;
  /** How many were started (pictures or clips) */
  started: number;
  /** Why some were not, in a sentence the person can act on */
  note: string | null;
}

/** "Your plan makes 2 at a time" and the like: the batch stops there, and what started keeps going. */
function batchStop(e: unknown, started: number, left: number, what: string): string | null {
  if (e instanceof ApiError && (e.code === "PARALLEL_LIMIT" || e.status === 429)) {
    return `${e.message} ${started} ${what} started; press again for the other ${left} once they finish.`;
  }
  if (e instanceof ApiError && e.code === "INSUFFICIENT_CREDITS") return `${e.message} ${started} ${what} started before the credits ran out.`;
  return null;
}

/**
 * "Draw every scene": a picture for each scene that has none (finished or being drawn). The total is
 * checked against the credits first; each picture is charged as it starts, like a single one.
 */
export async function drawAllScenes(principal: Principal, storyId: string, request?: Request, opts: { again?: boolean } = {}): Promise<BatchResult> {
  const story = await getStory(principal, storyId);
  if (story.status !== "READY") throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  // Again: every scene that is not being drawn right now (a new look, or new portraits to draw from).
  const todo = story.scenes.filter((s) => !s.picture || s.picture.status === "FAILED" || (opts.again && s.picture.status === "READY"));
  if (todo.length === 0) return { story, started: 0, note: "Every scene already has a picture." };
  // Every scene is drawn from the theme picture: one is drawn first when there is none.
  const themeNeeded = !story.theme || (story.theme.status === "FAILED" && story.theme.source === "made");
  const need = todo.reduce((n, s) => n + s.pictureCredits, 0) + (themeNeeded ? story.themeCredits : 0);
  const w = await wallet(orgIdOf(principal));
  if (!w.unmetered && w.credits < need) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", `Drawing ${todo.length} scene${todo.length === 1 ? "" : "s"}${themeNeeded ? " and the theme picture" : ""} needs ${need} credits; you have ${w.credits}. Top up, or draw scenes one at a time.`, { needed: need, balance: w.credits });
  }
  const theme = await themeFirst(principal, await owned(principal, storyId), todo.map((s) => s.id), request);
  if (!theme) {
    const n = todo.length;
    return {
      story: await getStory(principal, storyId),
      started: themeNeeded ? 1 : 0,
      note: `The theme picture is drawn first; then ${n === 1 ? "the scene is" : `all ${n} scenes are`} drawn from it, so every picture shares one look. You can leave this page.`,
    };
  }
  let started = 0;
  let note: string | null = null;
  for (const s of todo) {
    try {
      await createScenePicture(principal, storyId, s.id, request);
      started++;
    } catch (e) {
      note = batchStop(e, started, todo.length - started, started === 1 ? "picture" : "pictures");
      if (!note) throw e;
      break;
    }
  }
  return { story: await getStory(principal, storyId), started, note };
}

/**
 * "Make every scene": a priced quote in the Studio project for each scene without one (each starts
 * from its picture when it has one). Nothing is charged; `generateAllScenes` does that on one press.
 */
export async function produceAllScenes(principal: Principal, storyId: string): Promise<BatchResult & { credits: number }> {
  const story = await getStory(principal, storyId);
  if (story.status !== "READY") throw new ApiError(409, "CONFLICT", "The storybook is not ready yet.");
  let started = 0;
  for (const s of story.scenes) {
    if (s.quote && !s.quote.generated) continue; // already quoted
    if (s.asset && s.asset.status !== "FAILED") continue; // already made or being made
    await produceScene(principal, storyId, s.id);
    started++;
  }
  const after = await getStory(principal, storyId);
  const credits = after.scenes.reduce((n, s) => n + (s.quote && !s.quote.generated ? (s.quote.credits ?? 0) : 0), 0);
  return { story: after, started, credits, note: null };
}

/** "Generate all": every scene's waiting quote is generated, after one check that the credits cover them all. */
export async function generateAllScenes(principal: Principal, storyId: string): Promise<BatchResult> {
  const story = await getStory(principal, storyId);
  const waiting = story.scenes.filter((s) => s.quote && !s.quote.generated);
  if (waiting.length === 0) return { story, started: 0, note: "Nothing is waiting. Make the scenes first." };
  const need = waiting.reduce((n, s) => n + (s.quote!.credits ?? 0), 0);
  const w = await wallet(orgIdOf(principal));
  if (!w.unmetered && w.credits < need) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", `Making ${waiting.length} clip${waiting.length === 1 ? "" : "s"} needs ${need} credits; you have ${w.credits}. Top up, or generate scenes one at a time.`, { needed: need, balance: w.credits });
  }
  let started = 0;
  let note: string | null = null;
  for (const s of waiting) {
    try {
      await generateFromQuote(orgIdOf(principal), principal.userId, s.quote!.messageId);
      started++;
    } catch (e) {
      note = batchStop(e, started, waiting.length - started, started === 1 ? "clip" : "clips");
      if (!note) throw e;
      break;
    }
  }
  return { story: await getStory(principal, storyId), started, note };
}
