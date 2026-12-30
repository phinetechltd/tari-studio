import "server-only";
import crypto from "node:crypto";

import { Prisma, type GeneratedAsset, type StudioMessage } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { formatKES } from "@/lib/money";
import { ASPECT_RATIOS, fitQuote, isAspectRatio, MODES, secondsAllowed, secondsLabel, FAMILIES, type AspectRatio, type CatalogueModel, type GenerationMode } from "@/lib/generation-models";
import { creditsToCents, VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS, type Pricing } from "@/lib/pricing";
import { cleanScript, platformAspect, scriptSeconds, scriptText, studioChoicesSchema, type StudioChoices, type VideoScript } from "@/lib/prompt-recipes";
import { startImageThumb, type QuoteUsing, type StartImageRef } from "@/lib/studio-context";
import { DEFAULT_SCRIPT_SECONDS, DEFAULT_VIDEO_SECONDS, interpret, type Intent } from "@/lib/studio-intent";
import { countAttachments, filesForMode, routeMode, type AttachmentKind } from "@/lib/studio-routing";
import { BUILD_ON, buildOnPrompt, type BuildOnAction } from "@/lib/build-on";
import { pickSessionRefs, refsWanted, type RefKind } from "@/lib/session-refs";
import type { StudioRequest } from "@/lib/studio-request";

import { checkStoredMedia } from "./media-check";
import { modelByKey, modelsForMode, resolveModel } from "./ai-models";
import { feedbackFor, type FeedbackView } from "./brand-memory";
import { assetView, creditsFor, requestGeneration, type AssetView } from "./generation";
import { modeUnavailable } from "./higgsfield";
import { promptCharacters } from "./characters";
import { promptProduct } from "./products";
import { composePrompt } from "./prompt-context";
import { promptMetaOf, writeScript } from "./prompt-director";
import { defaultStartImage, storageKeyFor } from "./reference-images";
import { enqueue } from "./jobs";
import { getPricing } from "./pricing-store";
import { copyStored } from "./storage";
import { attachmentsFor, storedAttachment, type StoredAttachment } from "./studio-attachments";
import { templateContext } from "./templates";

/**
 * The Video Studio's conversation.
 *
 * The assistant is deliberately deterministic: a message becomes a *quote*
 * (what will be made, how long, which shape, what it costs in credits), and
 * nothing is generated or charged until the user presses Generate on it.
 * Slash commands pick the mode; plain words like "15 seconds" or "vertical"
 * fill in the settings. No language model is needed for any of this, so the
 * Studio works the same whichever AI provider is configured. Once Generate is
 * pressed, the worker's prompt director (prompt-director.ts) rewrites the
 * request for the model, when text AI is available.
 */

export interface QuoteMeta extends Intent {
  parentAssetId: string | null;
  /** The catalogue model it will run on; the mode's default when missing (quotes from before 3 Oct 2026) */
  modelKey?: string | null;
  /** A published template whose text goes in front of the prompt */
  templateId?: string | null;
  /** Characters whose names and descriptions go into the prompt */
  characterIds?: string[];
  /** The campaign the creative is for */
  campaignId?: string | null;
  /** The brand whose name, slogan and voice go into the prompt */
  brandId?: string | null;
  /** The product whose name, description and details go into the prompt */
  productId?: string | null;
  /** The picture that starts a video; null = words only. Chosen from the pictures of the items above. */
  startImage?: StartImageRef | null;
  /** Names and picture shown on the quote card; written when the quote is made */
  using?: QuoteUsing;
  /** Style, shot, camera, platform, things to avoid, "my exact words" */
  choices?: StudioChoices | null;
  /** "Improve": the result being improved and what to change */
  revision?: { fromAssetId: string; change: string } | null;
  /** Files attached to the message: shown on the quote, sent to the model at Generate */
  attachments?: QuoteAttachment[];
  /** How the attachments changed the kind of generation, in a sentence */
  routeNote?: string | null;
  /** Earlier media from this project the words pointed back to ("the same woman"), in a sentence */
  refsNote?: string | null;
  /** When the model takes fewer files than were attached, which are sent */
  fitNote?: string | null;
  /** The script the person approved (from /script): the video follows it */
  script?: VideoScript | null;
  /** Made with "Build on this" from an earlier result (src/lib/build-on.ts) */
  buildOn?: BuildOnAction | null;
}

/** An attached file as a quote keeps it (src/server/studio-attachments.ts holds the file). */
export interface QuoteAttachment {
  id: string;
  kind: AttachmentKind;
  name: string;
  durationSeconds: number | null;
  /** Picked from this project's earlier media because the words pointed back (src/lib/session-refs.ts) */
  fromProject?: boolean;
}

/**
 * The earlier media a request's words point back to ("the same woman", "the last video",
 * "continue it"): the project's attached files and finished results, most recent first. A
 * result is copied in as one of the project's files (once), so it is sent, shown and removed
 * like any attached file. Null when the words do not point back or nothing matches.
 */
async function sessionReferences(organizationId: string, thread: { id: string; createdById: string }, words: string): Promise<{ attachments: QuoteAttachment[]; note: string } | null> {
  const wanted = refsWanted(words);
  if (!wanted) return null;
  const copyStem = (assetId: string) => `studio/${organizationId}/${thread.id}/ref-${assetId}`;
  const [rows, assets] = await Promise.all([
    db.studioAttachment.findMany({ where: { organizationId, threadId: thread.id, kind: { in: wanted.kinds } }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.generatedAsset.findMany({
      where: { organizationId, threadId: thread.id, status: "READY", archivedAt: null, storageKey: { not: null }, mediaType: { in: wanted.kinds.filter((k): k is "IMAGE" | "VIDEO" => k !== "AUDIO") } },
      orderBy: { readyAt: "desc" },
      take: 30,
    }),
  ]);
  // A result copied in earlier is the result itself: it is a candidate once, as the result.
  const own = rows.filter((r) => !r.storageKey.includes("/ref-"));
  const candidates = [
    ...own.map((r) => ({ ref: `attachment:${r.id}`, kind: r.kind as RefKind, createdAt: r.createdAt, durationSeconds: r.durationSeconds })),
    ...assets.map((a) => ({ ref: `asset:${a.id}`, kind: a.mediaType as RefKind, createdAt: a.readyAt ?? a.createdAt, durationSeconds: a.durationSeconds })),
  ];
  const picked = pickSessionRefs(candidates, wanted);
  if (picked.length === 0) return null;
  const out: QuoteAttachment[] = [];
  for (const p of picked) {
    const [source, id] = p.ref.split(":") as ["attachment" | "asset", string];
    let row = source === "attachment" ? own.find((r) => r.id === id)! : rows.find((r) => r.storageKey.startsWith(copyStem(id)));
    if (!row && source === "asset") {
      const asset = assets.find((a) => a.id === id)!;
      // An earlier result whose file does not open is never sent to a model.
      if (!(await checkStoredMedia(asset.storageKey!, asset.mediaType === "IMAGE" ? "IMAGE" : "VIDEO")).ok) continue;
      const saved = await copyStored(asset.storageKey!, copyStem(asset.id));
      row = await db.studioAttachment.create({
        data: {
          organizationId,
          threadId: thread.id,
          createdById: thread.createdById,
          kind: asset.mediaType,
          name: asset.mediaType === "IMAGE" ? "Earlier picture" : "Earlier video",
          storageKey: saved.key,
          mimeType: saved.mimeType,
          bytes: saved.bytes,
          durationSeconds: asset.mediaType === "VIDEO" ? (asset.durationSeconds ?? null) : null,
        },
      });
    }
    if (row) out.push({ id: row.id, kind: row.kind as AttachmentKind, name: row.name, durationSeconds: row.durationSeconds, fromProject: true });
  }
  const what = (["IMAGE", "VIDEO", "AUDIO"] as const)
    .map((k) => {
      const n = out.filter((a) => a.kind === k).length;
      const word = k === "IMAGE" ? "picture" : k === "VIDEO" ? "clip" : "sound";
      return n ? `${n === 1 ? "the latest" : n} ${word}${n === 1 ? "" : "s"}` : null;
    })
    .filter(Boolean)
    .join(" and ");
  return { attachments: out, note: `You said “${wanted.phrase}”, so ${what} from this project ${out.length === 1 ? "goes" : "go"} with it. Remove any you do not want.` };
}

/** A SCRIPT message's meta: the script, and what the video made from it will use. */
export interface ScriptMeta extends Pick<QuoteMeta, "templateId" | "characterIds" | "campaignId" | "brandId" | "productId" | "choices"> {
  /** The person's brief */
  prompt: string;
  seconds: number;
  aspectRatio: AspectRatio;
  /** Set while the worker writes it */
  pending?: boolean;
  /** Absent while pending */
  script?: VideoScript;
}

export { interpret };

/** What the user chose to shape a prompt, from the Studio's context bar. */
export interface PromptContext {
  templateId?: string | null;
  characterIds?: string[];
  campaignId?: string | null;
  brandId?: string | null;
  productId?: string | null;
  /** undefined = the first available picture; null = words only */
  startImage?: StartImageRef | null;
}

/** Checks a context against the organisation, dropping anything that is not theirs or not available. */
export async function resolveContext(organizationId: string, ctx: PromptContext | undefined): Promise<Pick<QuoteMeta, "templateId" | "characterIds" | "campaignId" | "brandId" | "productId" | "startImage">> {
  if (!ctx) return {};
  const template = ctx.templateId ? await templateContext(ctx.templateId, organizationId) : null;
  const characters = ctx.characterIds?.length ? await promptCharacters(organizationId, ctx.characterIds) : [];
  const campaign = ctx.campaignId ? await db.campaign.findFirst({ where: { id: ctx.campaignId, organizationId }, select: { id: true } }) : null;
  const product = ctx.productId ? await promptProduct(organizationId, ctx.productId) : null;
  // A product brings its brand along when none was picked.
  const brandId = ctx.brandId ?? product?.brandId ?? null;
  const brand = brandId ? await db.brand.findFirst({ where: { id: brandId, organizationId, status: "ACTIVE" }, select: { id: true } }) : null;
  const resolved = {
    templateId: template?.id ?? null,
    characterIds: characters.map((c) => c.id),
    campaignId: campaign?.id ?? null,
    brandId: brand?.id ?? null,
    productId: product?.id ?? null,
  };
  // The starting picture: the person's choice if it is still one of theirs, words only if they chose that, else the best available.
  let startImage: StartImageRef | null;
  if (ctx.startImage === null) startImage = null;
  else if (ctx.startImage && (await storageKeyFor(organizationId, ctx.startImage, resolved))) startImage = ctx.startImage;
  else startImage = await defaultStartImage(organizationId, resolved);
  return { ...resolved, startImage };
}

/** The names a quote draws on and the picture a video starts from, for the quote card. */
async function describeContext(organizationId: string, meta: QuoteMeta): Promise<QuoteUsing> {
  const labels: string[] = [];
  const [brand, product, characters, template] = await Promise.all([
    meta.brandId ? db.brand.findFirst({ where: { id: meta.brandId, organizationId }, select: { name: true } }) : null,
    meta.productId ? promptProduct(organizationId, meta.productId) : null,
    meta.characterIds?.length ? promptCharacters(organizationId, meta.characterIds) : [],
    meta.templateId ? templateContext(meta.templateId, organizationId) : null,
  ]);
  if (brand) labels.push(`Brand: ${brand.name}`);
  if (product) labels.push(`Product: ${product.name}`);
  for (const c of characters) labels.push(`Character: ${c.name}`);
  if (template) labels.push(`Template: ${template.title}`);
  const thumb = meta.startImage ? startImageThumb(meta.startImage, meta.brandId) : null;
  const sourceLabel = meta.startImage ? ({ product: product?.name, character: characters[0]?.name, brand: brand ? `${brand.name} ${meta.startImage.id}` : undefined, template: template?.title } as Record<string, string | undefined>)[meta.startImage.source] : undefined;
  return { labels, start: thumb ? { thumb, label: sourceLabel ?? "your picture" } : null };
}

/**
 * The deterministic prompt (template, brand, product, characters, Studio choices, then the person's words).
 * It is stored on the asset at request time; the prompt director (prompt-director.ts) replaces it in the
 * worker with a rewrite, and it is what is sent whenever the director is off or unavailable.
 */
export { composePrompt };

/** What a project remembers between visits: the last pickers and Studio choices. */
export interface ThreadContext extends PromptContext {
  choices?: StudioChoices | null;
}

function threadContextOf(raw: Prisma.JsonValue | null | undefined): ThreadContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === "string" && v.length <= 64 ? v : null);
  const choices = studioChoicesSchema.safeParse(r.choices ?? {});
  const start = r.startImage as { source?: unknown; id?: unknown } | null | undefined;
  return {
    templateId: id(r.templateId),
    brandId: id(r.brandId),
    productId: id(r.productId),
    campaignId: id(r.campaignId),
    characterIds: Array.isArray(r.characterIds) ? r.characterIds.filter((x): x is string => typeof x === "string").slice(0, 3) : [],
    ...(start === null
      ? { startImage: null }
      : start && typeof start.source === "string" && typeof start.id === "string"
        ? { startImage: { source: start.source as StartImageRef["source"], id: start.id } }
        : {}),
    choices: choices.success ? choices.data : null,
  };
}

async function rememberContext(organizationId: string, threadId: string, patch: Partial<ThreadContext>): Promise<void> {
  const thread = await db.studioThread.findFirst({ where: { id: threadId, organizationId }, select: { context: true } });
  if (!thread) return;
  const next = { ...(threadContextOf(thread.context) ?? {}), ...patch };
  await db.studioThread.update({ where: { id: threadId }, data: { context: JSON.parse(JSON.stringify(next)) as Prisma.InputJsonValue } });
}
const DEFAULT_SECONDS = DEFAULT_VIDEO_SECONDS;

/** The model a quote runs on: its own when still offered, otherwise the mode's default (null if none is on). */
async function quoteModel(meta: QuoteMeta): Promise<CatalogueModel | null> {
  const options = await modelsForMode(meta.mode);
  return options.find((m) => m.key === meta.modelKey) ?? options[0] ?? null;
}

/** Puts a quote on a model: its key, and the nearest length and shape the model takes. */
function onModel(meta: QuoteMeta, model: CatalogueModel | null): QuoteMeta {
  if (!model) return { ...meta, modelKey: null };
  return { ...meta, ...fitQuote(model.family, meta.mode, meta.seconds, meta.aspectRatio), modelKey: model.key };
}

export async function quoteSummary(p: Pricing, meta: QuoteMeta): Promise<string> {
  const model = (await modelByKey(meta.modelKey)) ?? (await quoteModel(meta));
  const credits = creditsFor(p, meta.mode, meta.seconds ?? undefined, model);
  const whatByMode: Record<GenerationMode, string> = {
    image: `a ${meta.aspectRatio} image`,
    "image-edit": `a ${meta.aspectRatio} image from your pictures`,
    video: `a ${meta.seconds}-second ${meta.aspectRatio} video${meta.script ? " from your script" : ""}`,
    animate: `a ${meta.seconds}-second animation of your image`,
    reference: `a ${meta.seconds}-second ${meta.aspectRatio} video from your files`,
    edit: `a ${meta.seconds}-second edit of your clip`,
    extend: `a ${meta.seconds}-second continuation of your clip`,
  };
  const builtOn: Partial<Record<BuildOnAction, string>> = {
    "change-image": `a changed version of your ${meta.aspectRatio} image`,
    variation: `a new take on your ${meta.aspectRatio} image`,
  };
  const what = (meta.buildOn && builtOn[meta.buildOn]) ?? whatByMode[meta.mode];
  const on = model ? ` with ${model.label}` : "";
  return `Ready to make ${what}${on}. This uses ${credits} credits (${formatKES(creditsToCents(p, credits))} at the pay-as-you-go rate).`;
}

const helpText = (p: Pricing) => [
  "Describe what you want and I will prepare it. Nothing is charged until you press Generate.",
  `/video: a clip from a description (4 to 30 s; ${p.videoCreditsPerStep} credits per started ${p.videoStepSeconds} s).`,
  `/image: a still image (${p.imageCredits} credits).`,
  "/animate: bring a finished image from this project to life.",
  "/extend: continue the last finished clip.",
  "/script: a timed ad script (scenes, lines, voice-over, on-screen words) to read before the video is made. Free.",
  "/quote: captions, voice-over, music and other services, priced on request.",
  'Mention a length ("15 seconds") or a shape ("vertical", "16:9") and I will use it.',
  "Attach pictures, an MP4 clip or WAV audio with the paperclip: pictures make a new picture or start a video, a clip is edited, and audio guides the sound.",
  "Pick the language of speech and on-screen words under Choices on a quote.",
].join("\n");

const QUOTE_TEXT =
  "Captions and copy, voice-over, music, subtitles, revisions and platform resizes are priced on request. " +
  "Send the details from the order page's quote form and the team will reply with a price.";

// ── threads ──────────────────────────────────────────────────────────────

export async function listThreads(organizationId: string, opts: { archived?: boolean; q?: string } = {}) {
  const threads = await db.studioThread.findMany({
    where: {
      organizationId,
      archivedAt: opts.archived ? { not: null } : null,
      ...(opts.q ? { title: { contains: opts.q, mode: "insensitive" as const } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      updatedAt: true,
      archivedAt: true,
      _count: { select: { assets: true } },
    },
  });
  return threads.map((t) => ({
    id: t.id,
    title: t.title,
    updatedAt: t.updatedAt.toISOString(),
    archived: t.archivedAt !== null,
    clips: t._count.assets,
  }));
}

export async function createThread(organizationId: string, userId: string, title?: string, orderId?: string) {
  return db.studioThread.create({
    data: {
      organizationId,
      createdById: userId,
      title: (title?.trim() || "Untitled project").slice(0, 120),
      orderId: orderId ?? null,
    },
    select: { id: true, title: true },
  });
}

export async function ownedThread(organizationId: string, threadId: string) {
  const thread = await db.studioThread.findFirst({ where: { id: threadId, organizationId } });
  if (!thread) throw new ApiError(404, "NOT_FOUND", "Project not found.");
  return thread;
}

export interface MessageView {
  id: string;
  role: string;
  kind: string;
  body: string;
  meta: QuoteMeta | null;
  asset: AssetView | null;
  /** The signed-in person's thumbs, reasons and favourite on the result */
  feedback?: FeedbackView | null;
  createdAt: string;
}

function messageView(m: StudioMessage, assets: Map<string, GeneratedAsset>, feedback?: Map<string, FeedbackView>): MessageView {
  const asset = m.assetId ? assets.get(m.assetId) : undefined;
  return {
    id: m.id,
    role: m.role,
    kind: m.kind,
    body: m.body,
    meta: (m.meta as QuoteMeta | null) ?? null,
    asset: asset ? assetView(asset) : null,
    feedback: asset ? (feedback?.get(asset.id) ?? null) : null,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function threadDetail(organizationId: string, threadId: string, userId?: string) {
  const thread = await ownedThread(organizationId, threadId);
  const order = thread.orderId
    ? await db.order.findFirst({
        where: { id: thread.orderId, organizationId },
        select: { id: true, number: true, status: true, customerName: true, kind: true, imageTokens: true, videoSeconds: true, brief: true },
      })
    : null;
  const messages = await db.studioMessage.findMany({ where: { threadId }, orderBy: { createdAt: "asc" }, take: 500 });
  const assetIds = messages.map((m) => m.assetId).filter((x): x is string => Boolean(x));
  const assets = new Map(
    (await db.generatedAsset.findMany({ where: { id: { in: assetIds }, organizationId } })).map((a) => [a.id, a]),
  );
  const feedback = userId ? await feedbackFor(organizationId, userId, [...assets.keys()]) : undefined;
  return {
    thread: { id: thread.id, title: thread.title, archived: thread.archivedAt !== null, memory: thread.memory ?? null },
    /** The pickers and choices this project used last, to restore the Studio's context bar */
    context: threadContextOf(thread.context),
    order,
    messages: messages.map((m) => messageView(m, assets, feedback)),
  };
}

export async function messageDetail(organizationId: string, messageId: string, userId?: string): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({ where: { id: messageId, organizationId } });
  if (!m) throw new ApiError(404, "NOT_FOUND", "Message not found.");
  const assets = new Map<string, GeneratedAsset>();
  if (m.assetId) {
    const a = await db.generatedAsset.findFirst({ where: { id: m.assetId, organizationId } });
    if (a) assets.set(a.id, a);
  }
  const feedback = userId && m.assetId ? await feedbackFor(organizationId, userId, [m.assetId]) : undefined;
  return messageView(m, assets, feedback);
}

/** The most recent finished asset of a kind in a thread that can seed animate or extend. */
async function lastDerivable(organizationId: string, threadId: string, media: "IMAGE" | "VIDEO") {
  return db.generatedAsset.findFirst({
    where: { organizationId, threadId, mediaType: media, status: "READY", archivedAt: null, OR: [{ url: { not: null } }, { storageKey: { not: null } }] },
    orderBy: { readyAt: "desc" },
    select: { id: true },
  });
}

/**
 * The kind of generation a request runs as once its attachments are counted (src/lib/studio-routing.ts),
 * falling back when no switched-on model works from those files.
 */
async function routeFor(requested: GenerationMode, attachments: QuoteAttachment[], prompt?: string | null): Promise<{ mode: GenerationMode; reason: string | null }> {
  const routed = routeMode(requested, countAttachments(attachments), prompt);
  if (routed.mode === requested || (await modelsForMode(routed.mode)).length > 0) return routed;
  // A picture only opens the video when the person asked for that; otherwise it is never forced into the first frame.
  const base: GenerationMode = MODES[requested].media === "IMAGE" ? "image" : requested === "animate" ? "video" : requested;
  return { mode: base, reason: "No model that works from attached files is switched on, so they are not used." };
}

/** Which attached files the quote's model will get, when it takes fewer than were attached. */
function fitNoteFor(meta: QuoteMeta, model: CatalogueModel | null): string | null {
  if (!meta.attachments?.length || !model) return null;
  const all = filesForMode(meta.mode, meta.attachments);
  const sent = filesForMode(meta.mode, meta.attachments, FAMILIES[model.family].refs ?? null);
  return sent.length < all.length ? `${model.label} uses the first ${sent.length} of the ${all.length} files that fit this request.` : null;
}

/**
 * /script: the director writes a timed ad script from the brief, with the picked brand, product,
 * characters, template and language. Free; nothing is made until the person turns it into a video.
 * A reasoning model takes a minute or more, so the reply is a SCRIPT message marked pending and the
 * worker writes it (studio.script → writeScriptForMessage); the Studio polls it like a generation.
 */
async function scriptReply(
  organizationId: string,
  thread: { id: string; context: Prisma.JsonValue | null },
  intent: Intent,
  context: PromptContext | undefined,
): Promise<Prisma.StudioMessageUncheckedCreateInput> {
  const msg = { threadId: thread.id, organizationId, role: "ASSISTANT" } as const;
  if (!intent.prompt || intent.prompt.length < 3) {
    return {
      ...msg,
      kind: "TEXT",
      body: 'Describe the ad after /script, e.g. "/script 30 seconds: a landlord struggles with one shared meter, then sub-meters give every tenant their own units".',
    };
  }
  const resolved = await resolveContext(organizationId, context);
  const choices = threadContextOf(thread.context)?.choices ?? null;
  if (context) {
    await rememberContext(organizationId, thread.id, {
      templateId: resolved.templateId ?? null,
      brandId: resolved.brandId ?? null,
      productId: resolved.productId ?? null,
      campaignId: resolved.campaignId ?? null,
      characterIds: resolved.characterIds ?? [],
    });
  }
  const meta: ScriptMeta = {
    prompt: intent.prompt,
    seconds: Math.min(VIDEO_MAX_SECONDS, intent.seconds ?? DEFAULT_SCRIPT_SECONDS),
    aspectRatio: intent.aspectRatio,
    pending: true,
    templateId: resolved.templateId ?? null,
    characterIds: resolved.characterIds ?? [],
    campaignId: resolved.campaignId ?? null,
    brandId: resolved.brandId ?? null,
    productId: resolved.productId ?? null,
    choices,
  };
  return { ...msg, kind: "SCRIPT", body: "Writing the script…", meta: meta as unknown as Prisma.InputJsonValue };
}

/**
 * Worker step for /script: writes the pending script into its message. A slow or missing AI is
 * retried once; after that the message says what went wrong, so the card never waits forever.
 */
export async function writeScriptForMessage(messageId: string, finalAttempt: boolean): Promise<void> {
  const m = await db.studioMessage.findFirst({ where: { id: messageId, kind: "SCRIPT" } });
  const meta = m?.meta as unknown as ScriptMeta | null;
  if (!m || !meta?.pending) return;
  try {
    const script = await writeScript(m.organizationId, {
      brief: meta.prompt,
      seconds: meta.seconds,
      choices: meta.choices ?? null,
      brandId: meta.brandId,
      productId: meta.productId,
      templateId: meta.templateId,
      characterIds: meta.characterIds,
      threadId: m.threadId,
    });
    const { pending: _pending, ...rest } = meta;
    const done: ScriptMeta = { ...rest, script, seconds: Math.min(VIDEO_MAX_SECONDS, scriptSeconds(script)) };
    await db.studioMessage.update({ where: { id: m.id }, data: { body: scriptText(script), meta: done as unknown as Prisma.InputJsonValue } });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 503 && !finalAttempt) throw error; // the queue tries once more
    await db.studioMessage.update({ where: { id: m.id }, data: { kind: "TEXT", body: error.message, meta: Prisma.DbNull } });
  }
}

/** Seconds of an edit: the attached clip's own length, within what video models make. */
function editSeconds(attachments: QuoteAttachment[]): number {
  const clip = attachments.find((a) => a.kind === "VIDEO");
  return Math.min(VIDEO_MAX_SECONDS, Math.max(VIDEO_MIN_SECONDS, Math.ceil(clip?.durationSeconds ?? DEFAULT_SECONDS)));
}

/** A user turn: store it, then answer with a quote (or help, or a script). Nothing is charged here. */
export async function postMessage(
  organizationId: string,
  threadId: string,
  text: string,
  opts: { parentAssetId?: string | null; context?: PromptContext; attachmentIds?: string[] } = {},
): Promise<MessageView[]> {
  const thread = await ownedThread(organizationId, threadId);
  if (thread.archivedAt) throw new ApiError(409, "CONFLICT", "This project is archived. Restore it to keep working.");
  const trimmed = text.trim();
  if (!trimmed) throw new ApiError(422, "VALIDATION_FAILED", "Type what you want to make.");
  // The same limit as a generation's prompt, so a quote can never be made that would fail at Generate.
  if (trimmed.length > 2000) throw new ApiError(422, "VALIDATION_FAILED", "Keep the description under 2,000 characters.");

  const { command, meta } = interpret(trimmed);
  // Attached files are checked before anything is stored, so a missing one is an error the person can fix.
  const files = opts.attachmentIds?.length ? await attachmentsFor(organizationId, threadId, opts.attachmentIds) : [];
  const attachments: QuoteAttachment[] = files.map((f) => ({ id: f.id, kind: f.kind as AttachmentKind, name: f.name, durationSeconds: f.durationSeconds }));

  const user = await db.studioMessage.create({
    data: {
      threadId,
      organizationId,
      role: "USER",
      kind: "TEXT",
      body: trimmed.slice(0, 4000),
      ...(attachments.length ? { meta: { attachments } as unknown as Prisma.InputJsonValue } : {}),
    },
  });

  // First real message names an untitled project.
  if (thread.title === "Untitled project" && meta.prompt) {
    await db.studioThread.update({ where: { id: threadId }, data: { title: meta.prompt.slice(0, 60) } });
  } else {
    await db.studioThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
  }

  let reply: Prisma.StudioMessageUncheckedCreateInput;
  if (command === "help") {
    reply = { threadId, organizationId, role: "ASSISTANT", kind: "TEXT", body: helpText(await getPricing()) };
  } else if (command === "quote") {
    reply = { threadId, organizationId, role: "ASSISTANT", kind: "TEXT", body: QUOTE_TEXT };
  } else if (command === "script") {
    reply = await scriptReply(organizationId, thread, meta, opts.context);
  } else if (!meta.prompt || meta.prompt.length < 3) {
    reply = {
      threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "TEXT",
      body: `Describe the ${MODES[meta.mode].media === "IMAGE" ? "image" : "clip"} after the command, e.g. "${
        meta.mode === "image" ? "/image a smiling landlord holding a prepaid meter" : "/video a tenant tops up a prepaid meter with M-Pesa, 10 seconds, vertical"
      }".`,
    };
  } else {
    // No files attached, but the words point back ("the same woman", "the last video"): the project's earlier media come along.
    let refsNote: string | null = null;
    // A PDF brief alone is not media, so it does not stop the project's earlier media from coming along.
    if (!attachments.some((a) => (a.kind as string) !== "DOCUMENT") && !MODES[meta.mode].source) {
      const earlier = await sessionReferences(organizationId, thread, trimmed);
      if (earlier) {
        attachments.push(...earlier.attachments);
        refsNote = earlier.note;
      }
    }
    // Attached files decide the kind of generation: a picture from pictures, a clip edited, a picture animated…
    const routed = await routeFor(meta.mode, attachments, meta.prompt);
    meta.mode = routed.mode;
    if (meta.mode === "edit") meta.seconds = editSeconds(attachments);
    else if (MODES[meta.mode].media === "IMAGE") meta.seconds = null;
    else meta.seconds ??= DEFAULT_SECONDS;
    const fromFiles = filesForMode(meta.mode, attachments).length > 0;
    let parentAssetId: string | null = null;
    const source = fromFiles ? null : MODES[meta.mode].source;
    if (source) {
      const parent = opts.parentAssetId
        ? await db.generatedAsset.findFirst({
            where: { id: opts.parentAssetId, organizationId, mediaType: source, status: "READY", OR: [{ url: { not: null } }, { storageKey: { not: null } }] },
            select: { id: true },
          })
        : await lastDerivable(organizationId, threadId, source);
      if (!parent) {
        reply = {
          threadId,
          organizationId,
          role: "ASSISTANT",
          kind: "TEXT",
          body:
            source === "IMAGE"
              ? "There is no finished image in this project to animate yet. Make one with /image first."
              : "There is no finished clip in this project to extend yet. Make one with /video first.",
        };
        const created = await db.studioMessage.create({ data: reply });
        return [messageView(user, new Map()), messageView(created, new Map())];
      }
      parentAssetId = parent.id;
    }
    const resolved = await resolveContext(organizationId, opts.context);
    // The project's Studio choices (style, camera, platform…) carry on to each new quote.
    const choices = threadContextOf(thread.context)?.choices ?? null;
    const base: QuoteMeta = {
      ...meta,
      parentAssetId,
      ...resolved,
      // Attached files take the place of a starting picture.
      ...(fromFiles ? { startImage: null } : {}),
      ...(choices ? { choices } : {}),
      ...(attachments.length ? { attachments, routeNote: routed.reason } : {}),
      ...(refsNote ? { refsNote } : {}),
    };
    base.using = await describeContext(organizationId, base);
    const model = await quoteModel(base);
    let quote = onModel(base, model);
    if (attachments.length) quote.fitNote = fitNoteFor(quote, model);
    // A platform picked earlier sets the shape, unless this message names one itself.
    if (choices?.platform && !/\b\d{1,2}:\d{1,2}\b|vertical|portrait|landscape|horizontal|square|widescreen|reels?|tiktok|stories|status|youtube/i.test(trimmed)) {
      const family = quote.modelKey ? (await modelByKey(quote.modelKey))?.family : null;
      const shape = platformAspect(choices.platform, family ? FAMILIES[family].aspects : ASPECT_RATIOS);
      if (shape) quote = { ...quote, aspectRatio: shape };
    }
    if (opts.context) {
      await rememberContext(organizationId, threadId, {
        templateId: resolved.templateId ?? null,
        brandId: resolved.brandId ?? null,
        productId: resolved.productId ?? null,
        campaignId: resolved.campaignId ?? null,
        characterIds: resolved.characterIds ?? [],
        ...(opts.context.startImage === null ? { startImage: null } : opts.context.startImage ? { startImage: opts.context.startImage } : {}),
      });
    }
    reply = {
      threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "QUOTE",
      body: await quoteSummary(await getPricing(), quote),
      meta: quote as unknown as Prisma.InputJsonValue,
    };
  }

  const created = await db.studioMessage.create({ data: reply });
  if (created.kind === "SCRIPT") {
    await enqueue("studio.script", { messageId: created.id }, { dedupeKey: `studio.script:${created.id}`, organizationId, maxAttempts: 2 });
  }
  return [messageView(user, new Map()), messageView(created, new Map())];
}

/** Adjusts an unclaimed quote (length, shape, prompt, image or video) before generating. */
export async function updateQuote(
  organizationId: string,
  messageId: string,
  patch: { seconds?: number; aspectRatio?: string; prompt?: string; mode?: "image" | "video"; modelKey?: string; choices?: StudioChoices; removeAttachment?: string },
): Promise<MessageView> {
  // One edit at a time per quote: two quick changes (a style, then a platform) must both survive.
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "StudioMessage" WHERE "id" = ${messageId} FOR UPDATE`;
    const m = await tx.studioMessage.findFirst({ where: { id: messageId, organizationId, kind: "QUOTE", assetId: null } });
    if (!m) throw new ApiError(409, "CONFLICT", "This quote has already been generated or does not exist.");
    let meta = { ...(m.meta as unknown as QuoteMeta) };

    if (patch.removeAttachment) {
      // One click takes a file off the quote; the kind of generation follows what is left.
      const before = meta.attachments ?? [];
      const left = before.filter((a) => a.id !== patch.removeAttachment);
      if (left.length === before.length) throw new ApiError(422, "VALIDATION_FAILED", "That file is not on this quote.");
      const base: GenerationMode = MODES[meta.mode].media === "IMAGE" ? "image" : "video";
      const routed = left.length ? await routeFor(base, left, meta.prompt) : { mode: base, reason: null };
      meta.attachments = left;
      meta.mode = routed.mode;
      meta.routeNote = routed.reason;
      if (!left.some((a) => a.fromProject)) meta.refsNote = null;
      meta.seconds = routed.mode === "edit" ? editSeconds(left) : MODES[routed.mode].media === "VIDEO" ? (meta.seconds ?? DEFAULT_SECONDS) : null;
      meta.modelKey = null;
    }

    if (patch.mode && meta.attachments?.length && MODES[patch.mode].media !== MODES[meta.mode].media) {
      // With files attached, Image or Video picks the kind of generation the files call for.
      const routed = await routeFor(patch.mode, meta.attachments, meta.prompt);
      meta.mode = routed.mode;
      meta.routeNote = routed.reason;
      meta.aspectRatio = isAspectRatio(meta.aspectRatio) ? meta.aspectRatio : MODES[routed.mode].defaultAspect;
      meta.seconds = routed.mode === "edit" ? editSeconds(meta.attachments) : MODES[routed.mode].media === "VIDEO" ? (meta.seconds ?? DEFAULT_SECONDS) : null;
      meta.modelKey = null;
      if (filesForMode(routed.mode, meta.attachments).length) meta.startImage = null;
    } else if (patch.mode && !MODES[meta.mode].source && patch.mode !== meta.mode) {
      meta.mode = patch.mode;
      meta.aspectRatio = isAspectRatio(meta.aspectRatio) ? meta.aspectRatio : MODES[patch.mode].defaultAspect;
      meta.seconds = MODES[patch.mode].media === "VIDEO" ? (meta.seconds ?? DEFAULT_SECONDS) : null;
      meta.modelKey = null; // an image model cannot make the video: back to the mode's default
    }
    const chosen = patch.modelKey !== undefined ? await resolveModel(meta.mode, patch.modelKey) : await quoteModel(meta);
    meta = onModel(meta, chosen);
    if (meta.attachments?.length) meta.fitNote = fitNoteFor(meta, chosen);
    const family = meta.modelKey ? ((await modelByKey(meta.modelKey))?.family ?? null) : null;
    const spec = family ? FAMILIES[family] : null;
    if (patch.seconds !== undefined && meta.mode === "edit") {
      throw new ApiError(422, "VALIDATION_FAILED", "An edit keeps your clip's length. Trim the clip and attach it again to change it.");
    }
    if (patch.seconds !== undefined && MODES[meta.mode].media === "VIDEO") {
      const rule = spec?.seconds ?? { min: VIDEO_MIN_SECONDS, max: VIDEO_MAX_SECONDS };
      if (!secondsAllowed(rule, patch.seconds)) {
        throw new ApiError(422, "VALIDATION_FAILED", `Length must be ${secondsLabel(rule).replace(/ s$/, " seconds")} on this model.`);
      }
      meta.seconds = patch.seconds;
    }
    if (patch.aspectRatio !== undefined) {
      const allowed = spec?.aspects ?? ASPECT_RATIOS;
      if (!isAspectRatio(patch.aspectRatio) || !allowed.includes(patch.aspectRatio)) {
        throw new ApiError(422, "VALIDATION_FAILED", `Pick one of ${allowed.join(", ")}.`);
      }
      meta.aspectRatio = patch.aspectRatio;
    }
    if (patch.prompt !== undefined) {
      const p = patch.prompt.trim();
      if (p.length < 3 || p.length > 2000) throw new ApiError(422, "VALIDATION_FAILED", "Keep the prompt between 3 and 2,000 characters.");
      meta.prompt = p;
    }
    if (patch.choices !== undefined) {
      const before = meta.choices ?? {};
      const choices = studioChoicesSchema.parse({ ...before, ...patch.choices });
      meta.choices = choices;
      // Picking a platform sets the shape it needs (the nearest this model takes), unless a shape was set in the same change.
      if (patch.choices.platform && patch.choices.platform !== before.platform && patch.aspectRatio === undefined) {
        const shape = platformAspect(patch.choices.platform, spec?.aspects ?? (family ? null : ASPECT_RATIOS));
        if (shape) meta.aspectRatio = shape;
      }
      // The project remembers the choices for its next quotes ("my exact words" is per quote).
      const { exact: _exact, ...keep } = choices;
      await rememberContext(organizationId, m.threadId, { choices: keep });
    }
    if (meta.script) {
      const want = Math.min(VIDEO_MAX_SECONDS, scriptSeconds(meta.script));
      meta.routeNote = meta.seconds !== null && meta.seconds < want ? `The script runs ${want} seconds; at ${meta.seconds} seconds its last scenes are cut.` : null;
    }

    const updated = await tx.studioMessage.update({
      where: { id: m.id },
      data: { meta: meta as unknown as Prisma.InputJsonValue, body: await quoteSummary(await getPricing(), meta) },
    });
    return messageView(updated, new Map());
  }, { timeout: 20_000 });
}

/**
 * Generate from a quote. The asset, the token charge and the claim on the quote
 * are one transaction; a second press finds the quote already claimed.
 */
export async function generateFromQuote(
  organizationId: string,
  userId: string,
  messageId: string,
  opts: { mayProduceOrders?: boolean } = {},
): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({
    where: { id: messageId, organizationId, kind: { in: ["QUOTE", "GENERATION"] } },
  });
  if (!m) throw new ApiError(404, "NOT_FOUND", "Quote not found.");
  if (m.assetId) return messageDetail(organizationId, messageId);
  const meta = m.meta as unknown as QuoteMeta;

  // A project opened for a public order attaches its generations to that order.
  const thread = await db.studioThread.findUnique({ where: { id: m.threadId }, select: { orderId: true } });
  let orderId: string | null = null;
  if (thread?.orderId) {
    if (!opts.mayProduceOrders) throw new ApiError(403, "FORBIDDEN", "Only order managers can produce for an order.");
    const order = await db.order.findFirst({
      where: { id: thread.orderId, organizationId, status: { in: ["PAID", "IN_PRODUCTION"] } },
      select: { id: true },
    });
    if (!order) throw new ApiError(409, "CONFLICT", "This order is not in production. Reopen it before generating.");
    orderId = order.id;
  }

  // The attached files this mode and model use, read again in case one was removed since the quote.
  let attachments: StoredAttachment[] = [];
  if (meta.attachments?.length) {
    const model = await resolveModel(meta.mode, meta.modelKey);
    const wanted = filesForMode(meta.mode, meta.attachments, FAMILIES[model.family].refs ?? null);
    if (wanted.length) {
      const rows = await attachmentsFor(organizationId, m.threadId, wanted.map((a) => a.id));
      attachments = rows.map(storedAttachment);
    }
  }

  await requestGeneration(
    {
      organizationId,
      userId,
      mode: meta.mode,
      prompt: await composePrompt(organizationId, meta),
      campaignId: meta.campaignId ?? null,
      brandId: meta.brandId ?? null,
      context: {
        templateId: meta.templateId ?? null,
        characterIds: meta.characterIds ?? [],
        brandId: meta.brandId ?? null,
        productId: meta.productId ?? null,
        startImage: meta.startImage ?? null,
      },
      seconds: meta.seconds ?? undefined,
      aspectRatio: meta.aspectRatio,
      threadId: m.threadId,
      parentAssetId: meta.parentAssetId,
      orderId,
      modelKey: meta.modelKey ?? null,
      userPrompt: meta.prompt,
      choices: meta.choices ?? null,
      revision: meta.revision ?? null,
      attachments,
      script: meta.script ?? null,
    },
    async (tx, asset) => {
      const claimed = await tx.studioMessage.updateMany({
        where: { id: m.id, assetId: null },
        data: { assetId: asset.id, kind: "GENERATION" },
      });
      if (claimed.count !== 1) throw new ApiError(409, "CONFLICT", "This quote is already being generated.");
    },
  );
  return messageDetail(organizationId, messageId);
}

/** Offers the same settings again as a fresh quote (after a failure, or for another take). */
export async function requote(organizationId: string, messageId: string): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({
    where: { id: messageId, organizationId, kind: { in: ["QUOTE", "GENERATION"] } },
  });
  if (!m?.meta) throw new ApiError(404, "NOT_FOUND", "Nothing to repeat.");
  const old = m.meta as unknown as QuoteMeta;
  const meta = onModel(old, await quoteModel(old));
  const created = await db.studioMessage.create({
    data: {
      threadId: m.threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "QUOTE",
      body: await quoteSummary(await getPricing(), meta),
      meta: meta as unknown as Prisma.InputJsonValue,
    },
  });
  return messageView(created, new Map());
}

/**
 * "Build on this" (src/lib/build-on.ts): a quote that starts from a finished picture or clip, with its
 * words, brand, product, characters and template carried over. A result made outside a project (the
 * media library, a character page) gets a project of its own. Nothing is charged until Generate.
 */
export async function deriveQuote(organizationId: string, userId: string, assetId: string, action: BuildOnAction): Promise<MessageView> {
  const spec = BUILD_ON[action];
  const asset = await db.generatedAsset.findFirst({
    where: { id: assetId, organizationId, status: "READY", archivedAt: null },
  });
  if (!asset || asset.mediaType !== spec.from) {
    throw new ApiError(422, "VALIDATION_FAILED", spec.from === "IMAGE" ? "Pick a finished image." : "Pick a finished clip.");
  }
  if (!asset.url && !asset.storageKey) {
    throw new ApiError(422, "VALIDATION_FAILED", "This file can be downloaded but not used to start something new.");
  }
  const refused = modeUnavailable(spec.mode);
  if (refused) throw new ApiError(422, "MODE_UNAVAILABLE", refused, { mode: spec.mode });
  if ((await modelsForMode(spec.mode)).length === 0) {
    throw new ApiError(422, "MODE_UNAVAILABLE", `“${spec.label}” is not available right now. Try another option, or describe a new ${spec.from === "IMAGE" ? "picture" : "video"}.`);
  }
  let threadId = asset.threadId;
  if (!threadId) {
    threadId = (await createThread(organizationId, userId, `Built on: ${(promptMetaOf(asset).userPrompt ?? asset.prompt).slice(0, 50)}`)).id;
  }
  // Start from the person's words for the parent (not the long prompt that was sent), and keep what shaped it.
  const pm = promptMetaOf(asset);
  const base: QuoteMeta = {
    mode: spec.mode,
    prompt: buildOnPrompt(action, pm.userPrompt ?? asset.prompt),
    seconds: MODES[spec.mode].media === "IMAGE" ? null : spec.mode === "edit" ? Math.min(VIDEO_MAX_SECONDS, Math.max(VIDEO_MIN_SECONDS, asset.durationSeconds ?? DEFAULT_SECONDS)) : 5,
    aspectRatio: isAspectRatio(asset.aspectRatio) ? asset.aspectRatio : MODES[spec.mode].defaultAspect,
    parentAssetId: asset.id,
    buildOn: action,
    ...(await resolveContext(organizationId, {
      templateId: pm.templateId ?? null,
      brandId: pm.brandId ?? asset.brandId ?? null,
      productId: pm.productId ?? null,
      characterIds: pm.characterIds ?? [],
      campaignId: asset.campaignId ?? null,
      startImage: null, // the parent itself is the source
    })),
    ...(pm.choices ? { choices: { ...pm.choices, exact: false } } : {}),
  };
  base.using = await describeContext(organizationId, base);
  const meta = onModel(base, await quoteModel(base));
  const created = await db.studioMessage.create({
    data: {
      threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "QUOTE",
      body: await quoteSummary(await getPricing(), meta),
      meta: meta as unknown as Prisma.InputJsonValue,
    },
  });
  await db.studioThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
  return messageView(created, new Map());
}

/**
 * "Improve this": a new quote made from the one that produced a finished result, with the
 * person's suggestions added to the prompt. The context (brand, product, characters, template,
 * starting picture) is carried over, so the result changes in the way asked and nothing else.
 * Nothing is charged until the new quote is generated.
 */
export async function reviseQuote(organizationId: string, assetId: string, suggestions: string): Promise<MessageView> {
  const text = suggestions.trim().replace(/\s+/g, " ");
  if (text.length < 3) throw new ApiError(422, "VALIDATION_FAILED", "Say what to change, for example “warmer light, slower camera”.");
  if (text.length > 500) throw new ApiError(422, "VALIDATION_FAILED", "Keep the suggestions under 500 characters.");
  const asset = await db.generatedAsset.findFirst({ where: { id: assetId, organizationId, status: "READY", archivedAt: null } });
  if (!asset || !asset.threadId) throw new ApiError(422, "VALIDATION_FAILED", "Pick a finished image or video to improve.");
  const source = await db.studioMessage.findFirst({ where: { assetId: asset.id, organizationId, threadId: asset.threadId } });
  const old = source?.meta as unknown as QuoteMeta | null;
  if (!old) throw new ApiError(422, "VALIDATION_FAILED", "This one cannot be improved because its original request was not kept. Describe it again.");

  const stem = old.prompt.replace(/\s*Changes requested:.*$/s, "").trim();
  // The words keep the change (shown on the quote, and used if the director is unavailable); the director
  // gets it on its own, with the prompt that made the result, and changes only what was asked.
  const meta: QuoteMeta = { ...old, prompt: `${stem}. Changes requested: ${text}.`.slice(0, 1800), revision: { fromAssetId: asset.id, change: text } };
  const quote = onModel(meta, await quoteModel(meta));
  const created = await db.studioMessage.create({
    data: {
      threadId: asset.threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "QUOTE",
      body: await quoteSummary(await getPricing(), quote),
      meta: quote as unknown as Prisma.InputJsonValue,
    },
  });
  await db.studioThread.update({ where: { id: asset.threadId }, data: { updatedAt: new Date() } });
  return messageView(created, new Map());
}

/**
 * "Make this video" on a script: a video quote that follows the script scene by scene, with the
 * brand, product, characters, template and language it was written with. The person may send the
 * script back edited (a word on screen, a line of dialogue); the script card then keeps the edit.
 * Nothing is charged until the quote is generated.
 */
export async function quoteFromScript(organizationId: string, messageId: string, edited?: unknown): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({ where: { id: messageId, organizationId, kind: "SCRIPT" } });
  if (!m?.meta) throw new ApiError(404, "NOT_FOUND", "Script not found.");
  const thread = await ownedThread(organizationId, m.threadId);
  if (thread.archivedAt) throw new ApiError(409, "CONFLICT", "This project is archived. Restore it to keep working.");
  const sm = m.meta as unknown as ScriptMeta;
  if (sm.pending) throw new ApiError(409, "CONFLICT", "The script is still being written. It is ready in about a minute.");
  let script = cleanScript(sm.script, VIDEO_MAX_SECONDS);
  if (edited !== undefined) {
    script = cleanScript(edited, VIDEO_MAX_SECONDS);
    if (!script) throw new ApiError(422, "VALIDATION_FAILED", "Each scene needs something to see, and scenes must fit in 30 seconds.");
    const next: ScriptMeta = { ...sm, script, seconds: scriptSeconds(script) };
    await db.studioMessage.update({ where: { id: m.id }, data: { body: scriptText(script), meta: next as unknown as Prisma.InputJsonValue } });
  }
  if (!script) throw new ApiError(422, "VALIDATION_FAILED", "This script cannot be used. Write a new one with /script.");

  const length = Math.min(VIDEO_MAX_SECONDS, Math.max(VIDEO_MIN_SECONDS, scriptSeconds(script)));
  const base: QuoteMeta = {
    mode: "video",
    prompt: sm.prompt,
    seconds: length,
    aspectRatio: isAspectRatio(sm.aspectRatio) ? sm.aspectRatio : MODES.video.defaultAspect,
    parentAssetId: null,
    ...(await resolveContext(organizationId, {
      templateId: sm.templateId ?? null,
      brandId: sm.brandId ?? null,
      productId: sm.productId ?? null,
      characterIds: sm.characterIds ?? [],
      campaignId: sm.campaignId ?? null,
      startImage: null, // a script opens on its first scene, not on a picture
    })),
    choices: sm.choices ?? threadContextOf(thread.context)?.choices ?? null,
    script,
  };
  base.using = await describeContext(organizationId, base);
  // The first model that makes the whole script; otherwise the mode's default, and the note says what is cut.
  const options = await modelsForMode("video");
  const fits = options.find((o) => secondsAllowed(FAMILIES[o.family].seconds, length));
  const quote = onModel(base, fits ?? options[0] ?? null);
  if (quote.seconds !== null && quote.seconds < length) {
    quote.routeNote = `This model makes up to ${quote.seconds} seconds, so the script's last scenes are cut. Pick a model that makes ${length} seconds to keep them.`;
  }
  const created = await db.studioMessage.create({
    data: {
      threadId: m.threadId,
      organizationId,
      role: "ASSISTANT",
      kind: "QUOTE",
      body: await quoteSummary(await getPricing(), quote),
      meta: quote as unknown as Prisma.InputJsonValue,
    },
  });
  await db.studioThread.update({ where: { id: m.threadId }, data: { updatedAt: new Date() } });
  return messageView(created, new Map());
}

/**
 * A ready-to-generate request from the assistant (src/lib/studio-request.ts) placed in a new Studio
 * project as a quote: the kind, words, length, shape, model and what it uses are filled in, and a
 * script comes with its script card. The person checks the price and presses Generate there; nothing
 * is charged here. Ids are checked against the organisation, so another team's ids are dropped.
 */
export async function quoteFromRequest(organizationId: string, userId: string, r: StudioRequest): Promise<{ threadId: string; messageId: string }> {
  const thread = await createThread(organizationId, userId, r.prompt.slice(0, 60));
  const resolved = await resolveContext(organizationId, {
    brandId: r.brandId,
    productId: r.productId,
    characterIds: r.characterIds,
    templateId: r.templateId,
    // A video starts from the product's or a character's picture only when asked.
    startImage: r.startFrom === "picture" ? undefined : null,
  });
  await rememberContext(organizationId, thread.id, {
    templateId: resolved.templateId ?? null,
    brandId: resolved.brandId ?? null,
    productId: resolved.productId ?? null,
    campaignId: null,
    characterIds: resolved.characterIds ?? [],
  });
  await db.studioMessage.create({ data: { threadId: thread.id, organizationId, role: "USER", kind: "TEXT", body: `From the assistant: ${r.prompt}`.slice(0, 4000) } });

  let quote: MessageView;
  if (r.script) {
    const sm: ScriptMeta = {
      prompt: r.prompt,
      seconds: r.seconds ?? scriptSeconds(r.script),
      aspectRatio: r.aspectRatio,
      templateId: resolved.templateId ?? null,
      characterIds: resolved.characterIds ?? [],
      campaignId: null,
      brandId: resolved.brandId ?? null,
      productId: resolved.productId ?? null,
      choices: null,
      script: r.script,
    };
    const scriptMessage = await db.studioMessage.create({
      data: { threadId: thread.id, organizationId, role: "ASSISTANT", kind: "SCRIPT", body: scriptText(r.script), meta: sm as unknown as Prisma.InputJsonValue },
    });
    quote = await quoteFromScript(organizationId, scriptMessage.id);
    const patch: Parameters<typeof updateQuote>[2] = {};
    if (r.modelKey && r.modelKey !== quote.meta?.modelKey && (await modelsForMode("video")).some((m) => m.key === r.modelKey)) patch.modelKey = r.modelKey;
    if (quote.meta && r.aspectRatio !== quote.meta.aspectRatio) patch.aspectRatio = r.aspectRatio;
    if (Object.keys(patch).length) quote = await updateQuote(organizationId, quote.id, patch).catch(() => quote);
  } else {
    // "animate" is a video with a starting picture (it runs as image-to-video at Generate); without one, an ordinary video.
    const mode: GenerationMode = r.mode === "animate" ? "video" : r.mode;
    const base: QuoteMeta = {
      mode,
      prompt: r.prompt,
      seconds: MODES[mode].media === "IMAGE" ? null : (r.seconds ?? DEFAULT_SECONDS),
      aspectRatio: r.aspectRatio,
      parentAssetId: null,
      ...resolved,
    };
    base.using = await describeContext(organizationId, base);
    const options = await modelsForMode(mode);
    const model = options.find((m) => m.key === r.modelKey) ?? options[0] ?? null;
    const meta = onModel(base, model);
    const created = await db.studioMessage.create({
      data: { threadId: thread.id, organizationId, role: "ASSISTANT", kind: "QUOTE", body: await quoteSummary(await getPricing(), meta), meta: meta as unknown as Prisma.InputJsonValue },
    });
    quote = messageView(created, new Map());
  }
  return { threadId: thread.id, messageId: quote.id };
}

/**
 * Sets whether an unclaimed quote's video starts from a finished picture (a story scene's picture):
 * with a picture it runs as "animate" from it, without one as the video it was. Nothing is charged.
 */
export async function startQuoteFrom(organizationId: string, messageId: string, assetId: string | null): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({ where: { id: messageId, organizationId, kind: "QUOTE", assetId: null } });
  if (!m?.meta) throw new ApiError(409, "CONFLICT", "This quote has already been generated or does not exist.");
  const old = m.meta as unknown as QuoteMeta;
  let meta: QuoteMeta;
  if (assetId) {
    const picture = await db.generatedAsset.findFirst({ where: { id: assetId, organizationId, mediaType: "IMAGE", status: "READY", archivedAt: null }, select: { id: true } });
    if (!picture || (await modelsForMode("animate")).length === 0 || modeUnavailable("animate")) return messageView(m, new Map());
    meta = { ...old, mode: "animate", parentAssetId: picture.id, startImage: null };
  } else {
    if (old.mode !== "animate" || !old.parentAssetId) return messageView(m, new Map());
    meta = { ...old, mode: "video", parentAssetId: null };
  }
  meta.using = await describeContext(organizationId, meta);
  meta = onModel(meta, await quoteModel({ ...meta, modelKey: null }));
  const updated = await db.studioMessage.update({ where: { id: m.id }, data: { meta: meta as unknown as Prisma.InputJsonValue, body: await quoteSummary(await getPricing(), meta) } });
  return messageView(updated, new Map());
}

/**
 * Gives an unclaimed quote reference pictures that are already stored (a story's cast pictures and
 * theme picture): each is copied in as one of the project's files (once) and the quote runs as a
 * reference video, so the people and look come from the pictures. Left as it was when no switched-on
 * model works from pictures. Nothing is charged.
 */
export async function referenceQuote(organizationId: string, messageId: string, files: ReadonlyArray<{ storageKey: string; mimeType: string; name: string }>): Promise<MessageView> {
  const m = await db.studioMessage.findFirst({ where: { id: messageId, organizationId, kind: "QUOTE", assetId: null } });
  if (!m?.meta) throw new ApiError(409, "CONFLICT", "This quote has already been generated or does not exist.");
  const old = m.meta as unknown as QuoteMeta;
  if (!files.length || old.mode !== "video") return messageView(m, new Map());
  const thread = await db.studioThread.findUniqueOrThrow({ where: { id: m.threadId }, select: { id: true, createdById: true } });
  const existing = await db.studioAttachment.findMany({ where: { organizationId, threadId: thread.id, kind: "IMAGE" }, take: 200 });
  const attachments: QuoteAttachment[] = [...(old.attachments ?? [])];
  for (const f of files) {
    // The stem names the stored file it came from, so the same picture is copied in once.
    const stem = `studio/${organizationId}/${thread.id}/ref-${crypto.createHash("sha1").update(f.storageKey).digest("hex").slice(0, 16)}`;
    let row = existing.find((r) => r.storageKey.startsWith(stem));
    if (!row) {
      const saved = await copyStored(f.storageKey, stem);
      row = await db.studioAttachment.create({
        data: { organizationId, threadId: thread.id, createdById: thread.createdById, kind: "IMAGE", name: f.name.slice(0, 120), storageKey: saved.key, mimeType: saved.mimeType, bytes: saved.bytes },
      });
    }
    if (!attachments.some((a) => a.id === row!.id)) attachments.push({ id: row.id, kind: "IMAGE", name: row.name, durationSeconds: null, fromProject: true });
  }
  const routed = await routeFor("reference", attachments, old.prompt);
  if (routed.mode !== "reference") return messageView(m, new Map());
  let meta: QuoteMeta = { ...old, mode: "reference", attachments, startImage: null, routeNote: "The cast's pictures and the story's theme picture keep the faces, clothes and look the same as the scene pictures." };
  meta.using = await describeContext(organizationId, meta);
  meta = onModel(meta, await quoteModel({ ...meta, modelKey: null }));
  meta.fitNote = fitNoteFor(meta, (await modelsForMode(meta.mode)).find((x) => x.key === meta.modelKey) ?? null);
  const updated = await db.studioMessage.update({ where: { id: m.id }, data: { meta: meta as unknown as Prisma.InputJsonValue, body: await quoteSummary(await getPricing(), meta) } });
  return messageView(updated, new Map());
}
