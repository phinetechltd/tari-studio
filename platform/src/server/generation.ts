import "server-only";

import crypto from "node:crypto";

import type { GeneratedAsset, Prisma } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import {
  buildModelInput,
  FAMILIES,
  MODES,
  modelCredits,
  type AspectRatio,
  type CatalogueModel,
  type GenerationMode,
  type ModelFamily,
} from "@/lib/generation-models";
import { moderatePrompt } from "@/lib/moderation";
import { isPaidPlan, PricingError, videoCreditsFor, type Pricing } from "@/lib/pricing";
import { cleanScript, type StudioChoices, type VideoScript } from "@/lib/prompt-recipes";
import type { StartImageRef } from "@/lib/studio-context";

import { bytePlusCost, ledgerFor, readBytePlusUsage, usdMicrosToLedgerMilli } from "@/lib/provider-ledgers";

import { alertProviderOutOfCredits, claimAlert, getBytePlusPrices, recordUsage } from "./ai-credits";
import { isBytePlusRequest } from "./byteplus";
import { modelByKey, resolveModel } from "./ai-models";
import { GenerationProviderError, generationPlatforms, modeUnavailable, providerFor, providerForRequest, type GenerationProvider } from "./higgsfield";
import { reserveSlot } from "./generation-limits";
import { DeferJob, enqueue } from "./jobs";
import { notify } from "./notify";
import { attachGeneratedPicture } from "./picture-attach";
import { directAssetPrompt } from "./prompt-director";
import { providerUrlFor } from "./reference-images";
import { providerUrlsFor, type StoredAttachment } from "./studio-attachments";
import { labelStoredVideo } from "./ai-label";
import { checkStoredMedia } from "./media-check";
import { removeStored, saveFromUrl } from "./storage";
import { refund, spend, wallet } from "./credits";
import { getPricing } from "./pricing-store";

/**
 * Image and video generation, end to end:
 *
 *   requestGeneration   (web)     asset GENERATING + credits charged, one transaction
 *   content.generate    (worker)  submit to Higgsfield, remember its request id
 *   content.poll        (worker)  check status on a widening interval
 *        completed  ->  download into storage/, asset READY
 *        failed     ->  asset FAILED, credits refunded
 *
 * Every worker step is idempotent (the queue delivers at least once): each one
 * re-reads the asset and does nothing unless it is still GENERATING, and the
 * terminal transitions are conditional updates that only one caller can win.
 */

/** Give up on a generation that has not finished in this long, and refund it. */
const GIVE_UP_AFTER_MS = 30 * 60_000;
/** How long a generation may wait in the queue for a free model slot before it is refunded. */
const QUEUE_WAIT_MS = 2 * 60 * 60_000;
/** How soon a waiting generation looks for a free slot again. */
const SLOT_RETRY_MS = 15_000;

export interface GenerationRequest {
  organizationId: string;
  userId: string;
  mode: GenerationMode;
  prompt: string;
  seconds?: number;
  aspectRatio: AspectRatio;
  threadId?: string | null;
  orderId?: string | null;
  parentAssetId?: string | null;
  brandId?: string | null;
  /** The campaign this creative is for (listed on the campaign page) */
  campaignId?: string | null;
  /**
   * What shaped the prompt, kept in the asset's metadata. `startImage` is the picture that starts a video
   * (it turns a text-to-video request into image-to-video where the model supports it).
   */
  context?: { templateId?: string | null; characterIds?: string[]; brandId?: string | null; productId?: string | null; startImage?: StartImageRef | null } | null;
  /** A catalogue model (AiModel.key); the mode's default when not given */
  modelKey?: string | null;
  /** The person's own words, before context was added: what the prompt director starts from */
  userPrompt?: string | null;
  /** Style, shot, camera, platform, things to avoid, "my exact words" */
  choices?: StudioChoices | null;
  /** "Improve": the result being improved and what to change */
  revision?: { fromAssetId: string; change: string } | null;
  /** Files the person attached (pictures, clips, audio), sent to the model as references */
  attachments?: StoredAttachment[];
  /** A script the person approved; the director writes the prompt from it */
  script?: VideoScript | null;
  /** A finished picture is added to this character, template or brand, or kept as a story scene's (or the story's theme) picture; a theme picture then draws thenScenes */
  attachTo?: { kind: "character" | "template" | "brand" | "scene" | "story"; id: string; platform?: boolean; storyId?: string; thenScenes?: string[] } | null;
  /** What the picture is for (the director's recipe) */
  purpose?: "studio" | "character" | "template";
}

/**
 * Credits a request costs: the model's own rate when the admin set one,
 * otherwise the price list's (by default 2 per image, 22 per started 5 s of video).
 */
export function creditsFor(
  p: Pricing,
  mode: GenerationMode,
  seconds?: number,
  model?: Pick<CatalogueModel, "family" | "creditsPerImage" | "creditsPerStep"> | null,
): number {
  try {
    if (model) return modelCredits(p, model, seconds);
    if (MODES[mode].media === "IMAGE") return p.imageCredits;
    return videoCreditsFor(p, seconds ?? 5);
  } catch (e) {
    if (e instanceof PricingError) throw new ApiError(422, "VALIDATION_FAILED", e.message);
    throw e;
  }
}

/** The family that builds an existing asset's request: its catalogue model, or the built-in one for its mode. */
async function familyOf(asset: { modelKey: string | null }, mode: GenerationMode): Promise<ModelFamily> {
  const model = await modelByKey(asset.modelKey);
  return model?.family ?? (MODES[mode].media === "IMAGE" ? "soul" : "seedance");
}

/**
 * How many generations an organisation may run at once: its plan's parallel
 * jobs (by default Free 1, Basic 2, Pro 3, Max 8). The operator's INTERNAL
 * organisation, which fulfils paid orders, is not limited.
 */
export async function parallelLimit(organizationId: string, p: Pricing): Promise<number | null> {
  const [org, sub] = await Promise.all([
    db.organization.findUnique({ where: { id: organizationId }, select: { plan: true } }),
    db.subscription.findUnique({ where: { organizationId }, select: { plan: true, status: true } }),
  ]);
  if (org?.plan === "INTERNAL") return null;
  const key = sub && sub.status !== "EXPIRED" && isPaidPlan(sub.plan) ? sub.plan : "FREE";
  return p.plans[key].parallel;
}

/**
 * Creates the asset and charges its credits in one transaction, then queues the
 * work. `withinTx` lets a caller claim something atomically with the charge (the
 * Studio claims its quote message, so a double-click cannot generate twice).
 */
export async function requestGeneration(
  req: GenerationRequest,
  withinTx?: (tx: Tx, asset: GeneratedAsset) => Promise<void>,
): Promise<GeneratedAsset> {
  const prompt = req.prompt.trim();
  if (prompt.length < 3) throw new ApiError(422, "VALIDATION_FAILED", "Describe what you want in a few words.");
  if (prompt.length > 2000) throw new ApiError(422, "VALIDATION_FAILED", "Keep the prompt under 2,000 characters.");
  // Acceptable Use and Responsible AI Policy: refused before anything is charged or sent to a model.
  const verdict = moderatePrompt(prompt, req.script ? JSON.stringify(req.script) : null);
  if (!verdict.allowed) {
    await audit({ organizationId: req.organizationId, userId: req.userId, action: "GENERATION_REFUSED", entity: "GeneratedAsset", changes: { category: verdict.category, mode: req.mode } });
    throw new ApiError(422, "CONTENT_REFUSED", verdict.message!, { category: verdict.category });
  }
  const pricing = await getPricing();
  const model = await resolveModel(req.mode, req.modelKey);
  const cost = creditsFor(pricing, req.mode, req.seconds, model);
  // A picture can start a video where the model has an image-to-video endpoint: the request then runs as "animate".
  const startImage = req.mode === "video" && req.context?.startImage && model.endpoints.animate ? req.context.startImage : null;
  const mode: GenerationMode = startImage ? "animate" : req.mode;
  const spec = MODES[mode];
  // A kind the generation service in use does not make is refused here, before anything is charged.
  const refused = modeUnavailable(mode);
  if (refused) throw new ApiError(422, "MODE_UNAVAILABLE", refused, { mode });

  const limit = await parallelLimit(req.organizationId, pricing);
  if (limit !== null) {
    const running = await db.generatedAsset.count({ where: { organizationId: req.organizationId, status: "GENERATING" } });
    if (running >= limit) {
      throw new ApiError(
        429,
        "PARALLEL_LIMIT",
        `Your plan runs ${limit} generation${limit === 1 ? "" : "s"} at a time. Wait for one to finish, or upgrade for more.`,
        { limit, running },
      );
    }
  }

  const attached = req.attachments ?? [];
  const attachedImages = attached.filter((a) => a.kind === "IMAGE");
  const attachedVideos = attached.filter((a) => a.kind === "VIDEO");
  // An attached picture is the first frame of an animate request; no earlier result is needed.
  const attachedSource = mode === "animate" && attachedImages.length > 0;
  // An earlier result this one builds on (src/lib/build-on.ts): the source of animate and extend, the clip
  // a video edit changes, or the first picture of a picture made from pictures.
  const parentMedia = spec.source ?? (mode === "edit" ? "VIDEO" : mode === "image-edit" ? "IMAGE" : null);
  const parent = req.parentAssetId
    ? await db.generatedAsset.findFirst({
        where: { id: req.parentAssetId, organizationId: req.organizationId, status: "READY", archivedAt: null },
        select: { mediaType: true, url: true, storageKey: true },
      })
    : null;
  if (req.parentAssetId && (!parent || (parentMedia && parent.mediaType !== parentMedia) || (!parent.url && !parent.storageKey))) {
    throw new ApiError(422, "VALIDATION_FAILED", `Pick a finished ${(parentMedia ?? "image").toLowerCase()} to build on.`);
  }
  // The earlier result must still open: a damaged file is never sent to a model.
  if (parent?.storageKey && !(await checkStoredMedia(parent.storageKey, parent.mediaType === "IMAGE" ? "IMAGE" : "VIDEO")).ok) {
    throw new ApiError(422, "VALIDATION_FAILED", `That ${parent.mediaType === "IMAGE" ? "picture" : "video"} can no longer be opened. Pick another one to build on.`);
  }
  const fromParent = Boolean(parent && parentMedia);
  if (mode === "edit" && attachedVideos.length === 0 && !fromParent) throw new ApiError(422, "VALIDATION_FAILED", "Attach the clip to change.");
  if ((mode === "image-edit" && attachedImages.length === 0 && !fromParent) || (mode === "reference" && attached.length === 0)) {
    throw new ApiError(422, "VALIDATION_FAILED", `${spec.label} needs the files you attach.`);
  }
  if (spec.source && !startImage && !attachedSource && !fromParent) {
    throw new ApiError(422, "VALIDATION_FAILED", `${spec.label} starts from an existing ${spec.source.toLowerCase()}.`);
  }

  // Validate the provider body now, so a bad request fails here and not in the worker.
  try {
    const placeholder = (kind: string) => attached.filter((a) => a.kind === kind).map((_, i) => `https://placeholder.invalid/${kind}/${i}`);
    const asSource = mode === "edit" && !fromParent ? placeholder("VIDEO").slice(1) : mode === "animate" && attachedSource ? [] : placeholder("VIDEO");
    const images = mode === "image-edit" && fromParent ? ["https://placeholder.invalid/parent", ...placeholder("IMAGE")] : placeholder("IMAGE");
    buildModelInput(model.family, mode, {
      prompt,
      seconds: req.seconds,
      aspectRatio: req.aspectRatio,
      sourceUrl: spec.source || mode === "edit" ? "https://placeholder.invalid/source" : undefined,
      imageUrls: mode === "animate" ? [] : images.slice(0, FAMILIES[model.family].refs?.images ?? images.length),
      videoUrls: asSource,
      audioUrls: placeholder("AUDIO"),
    });
  } catch (e) {
    throw new ApiError(422, "VALIDATION_FAILED", (e as Error).message);
  }

  const asset = await db.$transaction(async (tx) => {
    const created = await tx.generatedAsset.create({
      data: {
        organizationId: req.organizationId,
        brandId: req.brandId ?? null,
        campaignId: req.campaignId ?? null,
        status: "GENERATING",
        mediaType: spec.media,
        model: model.endpoints[mode]!,
        modelKey: model.key,
        prompt,
        requestId: `gen_${crypto.randomUUID()}`,
        createdById: req.userId,
        durationSeconds: spec.media === "VIDEO" ? (req.seconds ?? 5) : null,
        aspectRatio: req.aspectRatio,
        resolution: FAMILIES[model.family].resolution,
        threadId: req.threadId ?? null,
        orderId: req.orderId ?? null,
        parentAssetId: req.parentAssetId ?? null,
        metadata: {
          mode,
          ...(req.context?.templateId ? { templateId: req.context.templateId } : {}),
          ...(req.context?.characterIds?.length ? { characterIds: req.context.characterIds } : {}),
          ...(req.context?.brandId ? { brandId: req.context.brandId } : {}),
          ...(req.context?.productId ? { productId: req.context.productId } : {}),
          ...(startImage ? { startImage: { source: startImage.source, id: startImage.id } } : {}),
          ...(req.userPrompt?.trim() ? { userPrompt: req.userPrompt.trim().slice(0, 2000) } : {}),
          ...(req.choices && Object.values(req.choices).some((v) => v !== null && v !== undefined && v !== "" && v !== false)
            ? { choices: JSON.parse(JSON.stringify(req.choices)) as Prisma.InputJsonObject }
            : {}),
          ...(req.revision ? { revision: { fromAssetId: req.revision.fromAssetId, change: req.revision.change.slice(0, 500) } } : {}),
          ...(attached.length ? { attachments: attached.map((a) => ({ key: a.key, mimeType: a.mimeType, kind: a.kind, durationSeconds: a.durationSeconds ?? null, ...(a.role ? { role: a.role } : {}) })) } : {}),
          ...(req.script ? { script: JSON.parse(JSON.stringify(req.script)) as Prisma.InputJsonObject } : {}),
          ...(req.attachTo ? { attachTo: { kind: req.attachTo.kind, id: req.attachTo.id, ...(req.attachTo.platform ? { platform: true } : {}), ...(req.attachTo.storyId ? { storyId: req.attachTo.storyId } : {}), ...(req.attachTo.thenScenes?.length ? { thenScenes: req.attachTo.thenScenes } : {}) } } : {}),
          ...(req.purpose && req.purpose !== "studio" ? { purpose: req.purpose } : {}),
        } satisfies Prisma.InputJsonValue,
      },
    });

    const charged = await spend(tx, {
      organizationId: req.organizationId,
      credits: cost,
      assetId: created.id,
      userId: req.userId,
    });
    const asset = await tx.generatedAsset.update({ where: { id: created.id }, data: { tokensCharged: charged } });

    if (req.orderId) {
      await tx.order.updateMany({ where: { id: req.orderId, status: "PAID" }, data: { status: "IN_PRODUCTION" } });
    }
    if (req.threadId) await tx.studioThread.update({ where: { id: req.threadId }, data: { updatedAt: new Date() } });
    if (withinTx) await withinTx(tx, asset);
    return asset;
  });

  await enqueue("content.generate", { assetId: asset.id }, {
    dedupeKey: `content.generate:${asset.id}`,
    organizationId: asset.organizationId,
    maxAttempts: 4,
  });

  await audit({
    organizationId: req.organizationId,
    userId: req.userId,
    action: "GENERATION_REQUEST",
    entity: "GeneratedAsset",
    entityId: asset.id,
    changes: { mode, startImage: startImage?.source ?? null, model: model.key, seconds: req.seconds ?? null, credits: asset.tokensCharged, orderId: req.orderId ?? null },
  });
  await warnIfWalletEmpty(req.organizationId, pricing);
  return asset;
}

/** Tells the owners once when the wallet can no longer pay for an image; re-arms when it can again. */
async function warnIfWalletEmpty(organizationId: string, pricing: Pricing): Promise<void> {
  try {
    const w = await wallet(organizationId);
    if (w.unmetered) return;
    const key = `credits-empty:${organizationId}`;
    if (w.credits >= pricing.imageCredits) {
      await db.alertMark.deleteMany({ where: { key } });
      return;
    }
    if (!(await claimAlert(key))) return;
    await notify({
      event: "credits.empty",
      organizationId,
      title: w.credits === 0 ? "Your credits are used up" : `Only ${w.credits} credit${w.credits === 1 ? "" : "s"} left`,
      body: "Top up or choose a plan to keep making images and videos.",
      href: "/billing",
    });
  } catch (error) {
    console.error("[generation] wallet warning failed", error);
  }
}

/** Marks a generation failed (once) and refunds its credits. */
export async function failGeneration(assetId: string, reason: string): Promise<boolean> {
  const won = await db.generatedAsset.updateMany({
    where: { id: assetId, status: "GENERATING" },
    data: { status: "FAILED", error: reason.slice(0, 500), failedAt: new Date() },
  });
  if (won.count !== 1) return false;

  const refunded = await refund(assetId, reason.slice(0, 200));
  const asset = await db.generatedAsset.findUnique({
    where: { id: assetId },
    select: { organizationId: true, createdById: true, mediaType: true, threadId: true },
  });
  if (asset) {
    await notify({
      event: "generation.failed",
      organizationId: asset.organizationId,
      userIds: [asset.createdById],
      title: `Your ${asset.mediaType === "IMAGE" ? "image" : "video"} could not be made`,
      body: `${reason.slice(0, 200)}${refunded && !/credits were returned/i.test(reason) ? ` ${refunded} credits were returned.` : ""}`,
      href: asset.threadId ? `/content?project=${asset.threadId}` : "/content/assets",
    }).catch((error) => console.error("[generation] failure notice", error));
    await audit({
      organizationId: asset.organizationId,
      userId: asset.createdById,
      action: "GENERATION_FAILED",
      entity: "GeneratedAsset",
      entityId: assetId,
      changes: { reason, refundedCredits: refunded },
    });
  }
  return true;
}

function pollDelayMs(n: number): number {
  // 5 s, 5 s, 8 s, 12 s, then every 20 s.
  return [5_000, 5_000, 8_000, 12_000][n] ?? 20_000;
}

async function schedulePoll(asset: { id: string; organizationId: string; metadata?: Prisma.JsonValue | null }, n: number): Promise<void> {
  // A render started again after a failure polls under fresh keys (a job's key is kept once it has run).
  const retry = (asset.metadata as { autoRetries?: number } | null)?.autoRetries ?? 0;
  await enqueue("content.poll", { assetId: asset.id, n }, {
    dedupeKey: retry ? `content.poll:${asset.id}:r${retry}:${n}` : `content.poll:${asset.id}:${n}`,
    runAt: new Date(Date.now() + pollDelayMs(n)),
    organizationId: asset.organizationId,
    maxAttempts: 3,
  });
}

/** A model's refusal of a request, as a clause for the person ("this model takes prompts up to …"). */
function friendlyModelError(message: string): string {
  const m = message.trim().replace(/[.\s]+$/, "");
  return m.charAt(0).toLowerCase() + m.slice(1);
}

/** Keeps the provider's own failure text on the asset for support; people see a plain message. */
async function keepProviderDetail(assetId: string, detail: string): Promise<void> {
  await db.$executeRaw`
    UPDATE "GeneratedAsset"
       SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{providerError}', to_jsonb(${detail.slice(0, 500)}::text))
     WHERE "id" = ${assetId}
  `.catch((error) => console.error("[generation] provider detail not kept", assetId, error));
}

/** How many times a render that failed at the provider is started again, on its own, before it is refunded. */
export const AUTO_RETRIES = 1;

/** The platform a request went to, from its request id. */
function platformOf(externalRequestId: string | null): "byteplus" | "higgsfield" | null {
  if (!externalRequestId) return null;
  if (externalRequestId.startsWith("sim")) return null;
  return isBytePlusRequest(externalRequestId) ? "byteplus" : "higgsfield";
}

/**
 * Starts a render that failed at the provider once more, on the other platform when falling back is on,
 * before giving up. The credits stay spent until it finally fails. False when it has had its retries.
 */
async function retryRender(asset: GeneratedAsset, why: string): Promise<boolean> {
  const md = (asset.metadata ?? {}) as Prisma.JsonObject & { autoRetries?: number; slotAt?: string };
  const tries = typeof md.autoRetries === "number" ? md.autoRetries : 0;
  if (tries >= AUTO_RETRIES) return false;
  const avoid = platformOf(asset.externalRequestId);
  const { slotAt: _slot, ...rest } = md;
  void _slot;
  const won = await db.generatedAsset.updateMany({
    where: { id: asset.id, status: "GENERATING", externalRequestId: asset.externalRequestId },
    data: {
      externalRequestId: null,
      providerMilliCredits: null,
      providerUsdMicros: null,
      metadata: { ...rest, autoRetries: tries + 1, ...(avoid ? { avoidPlatform: avoid } : {}), lastRetryReason: why.slice(0, 200) } as Prisma.InputJsonObject,
    },
  });
  if (won.count !== 1) return true; // another worker already moved it on
  console.warn(`[generation] retrying ${asset.id} (${why.slice(0, 200)})${avoid ? `, away from ${avoid}` : ""}`);
  await enqueue("content.generate", { assetId: asset.id }, {
    dedupeKey: `content.generate:${asset.id}:retry${tries + 1}`,
    organizationId: asset.organizationId,
    maxAttempts: 4,
  });
  return true;
}

/** "picture" or "video", for the person's messages. */
function serviceOf(mediaType: string): string {
  return mediaType === "IMAGE" ? "picture service" : "video service";
}

/** Worker step 1: send the request to the provider. */
export async function submitGeneration(assetId: string, finalAttempt: boolean): Promise<void> {
  const asset = await db.generatedAsset.findUnique({
    where: { id: assetId },
    include: { parent: { select: { url: true, storageKey: true, mimeType: true, mediaType: true } } },
  });
  if (!asset || asset.status !== "GENERATING") return;
  if (asset.externalRequestId) {
    await schedulePoll(asset, 0);
    return;
  }

  const meta = (asset.metadata ?? {}) as {
    mode?: GenerationMode;
    startImage?: StartImageRef;
    brandId?: string;
    productId?: string;
    characterIds?: string[];
    templateId?: string;
  };
  const mode = (meta.mode ?? (asset.mediaType === "IMAGE" ? "image" : "video")) as GenerationMode;

  let billedTo: "platform" | "organization" = "platform";
  let generationProviderName: string | null = null;
  try {
    // The prompt director rewrites the request once (or the composed prompt is kept); never blocks the generation.
    const prompt = await directAssetPrompt(asset);
    // The director's rewrite is checked too: a refusal here returns the credits like any other failure.
    const checked = moderatePrompt(prompt);
    if (!checked.allowed) {
      await audit({ organizationId: asset.organizationId, action: "GENERATION_REFUSED", entity: "GeneratedAsset", entityId: asset.id, changes: { category: checked.category, stage: "director" } });
      await failGeneration(asset.id, `${checked.message} Your credits were returned.`);
      return;
    }

    // A free slot for this model, and on the platform (src/server/generation-limits.ts). A busy model is
    // not a failure: the job waits in the queue and tries again, for up to QUEUE_WAIT_MS.
    const slot = await reserveSlot(asset.id, asset.modelKey);
    if (!slot.ok) {
      if (Date.now() - asset.createdAt.getTime() > QUEUE_WAIT_MS) {
        await failGeneration(asset.id, "So many people are generating right now that this one could not start. Your credits were returned; please try again in a few minutes.");
        return;
      }
      throw new DeferJob(SLOT_RETRY_MS, slot.reason === "model" ? `Waiting for a free slot on this model (${slot.inUse} of ${slot.cap} in use)` : `Waiting for a free slot (${slot.inUse} of ${slot.cap} in use across the platform)`);
    }

    // The platforms it may go to: the chosen one, then the other when falling back is on (src/server/higgsfield.ts).
    // A retry after a failed render goes to the other platform first, when there is one.
    const avoid = (asset.metadata as { avoidPlatform?: string } | null)?.avoidPlatform;
    const listed = generationPlatforms() as string[];
    const platforms = (avoid && listed.length > 1 ? [...listed.filter((p) => p !== avoid), ...listed.filter((p) => p === avoid)] : listed) as ReturnType<typeof generationPlatforms>;

    /** Sends the request to one platform. "submitted" when it took it; "handled" when the asset already failed for a reason no platform can fix. */
    const sendTo = async (provider: GenerationProvider): Promise<"submitted" | "handled"> => {
      // The earlier result it builds on goes to the provider from our copy (a provider's link expires); a
      // clip still at the provider is used where it is.
      let parentUrl: string | undefined;
      if (asset.parent) {
        const p = asset.parent;
        if (p.mediaType === "VIDEO" && p.url) parentUrl = p.url;
        else if (p.storageKey) {
          try {
            const sent = await providerUrlsFor([{ key: p.storageKey, mimeType: p.mimeType ?? (p.mediaType === "IMAGE" ? "image/png" : "video/mp4"), kind: p.mediaType === "IMAGE" ? "IMAGE" : "VIDEO" }], provider);
            parentUrl = sent.images[0] ?? sent.videos[0];
          } catch (e) {
            if (e instanceof GenerationProviderError) throw e;
            console.error("[generation] earlier result unreadable", asset.id, e);
            await failGeneration(asset.id, "The picture or clip this builds on could not be read. Your credits were returned.");
            return "handled";
          }
        } else parentUrl = p.url ?? undefined;
      }
      // A starting picture is sent to the provider first; a video is never started from a picture it never received.
      let sourceUrl = mode === "image-edit" ? undefined : parentUrl;
      if (meta.startImage && !sourceUrl) {
        sourceUrl = await providerUrlFor(asset.organizationId, meta.startImage, meta, provider);
      }
      // Attached files go to the provider first; each kind lands in the field its endpoint documents.
      let refs = { images: [] as string[], videos: [] as string[], audios: [] as string[] };
      const attached = (meta as { attachments?: StoredAttachment[] }).attachments ?? [];
      if (attached.length) {
        try {
          refs = await providerUrlsFor(attached, provider);
        } catch (e) {
          if (e instanceof GenerationProviderError) throw e;
          console.error("[generation] attachment unreadable", asset.id, e);
          await failGeneration(asset.id, "One of the files you attached could not be read. Attach it again and retry; your credits were returned.");
          return "handled";
        }
        if (mode === "animate" && !sourceUrl) sourceUrl = refs.images.shift();
        if (mode === "edit" && !sourceUrl) sourceUrl = refs.videos.shift();
      }
      const family = await familyOf(asset, mode);
      // A picture made from an earlier picture: that picture leads, the attached ones follow (within the model's limit).
      if (mode === "image-edit" && parentUrl) refs.images = [parentUrl, ...refs.images].slice(0, FAMILIES[family].refs?.images ?? 1);
      let input: Record<string, unknown>;
      try {
        input = buildModelInput(family, mode, {
          prompt,
          seconds: asset.durationSeconds ?? undefined,
          aspectRatio: (asset.aspectRatio ?? MODES[mode].defaultAspect) as AspectRatio,
          sourceUrl,
          endImageUrl: mode === "animate" ? refs.images[0] : undefined,
          imageUrls: mode === "animate" ? [] : refs.images,
          videoUrls: refs.videos,
          audioUrls: refs.audios,
        });
      } catch (e) {
        console.error("[generation] request not accepted by the model", asset.id, e);
        await failGeneration(asset.id, `This request does not suit the chosen model (${friendlyModelError((e as Error).message)}). Your credits were returned.`);
        return "handled";
      }
      // What the platform will be charged, recorded as usage when the render completes.
      // Generation is platform-managed, so every finished render draws on the platform balance.
      const cost = provider.billedTo === "platform" && asset.providerMilliCredits === null ? await provider.estimate(asset.model, input, mode) : null;
      const requestId = await provider.submit(asset.model, input, mode);
      await db.generatedAsset.update({
        where: { id: asset.id },
        data: {
          externalRequestId: requestId,
          ...(cost ? { providerMilliCredits: cost.milliCredits, providerUsdMicros: cost.usdMicros } : {}),
          ...(provider.name !== platforms[0] ? { metadata: { ...((asset.metadata ?? {}) as Prisma.JsonObject), platform: provider.name, fellBackFrom: platforms[0] } as Prisma.InputJsonObject } : {}),
        },
      });
      await schedulePoll(asset, 0);
      return "submitted";
    };

    for (const [i, platform] of platforms.entries()) {
      const isLast = i === platforms.length - 1;
      try {
        const provider = providerFor(platform);
        billedTo = provider.billedTo;
        generationProviderName = provider.name;
        await sendTo(provider);
        return;
      } catch (e) {
        if (!(e instanceof GenerationProviderError) || isLast) throw e;
        // This platform cannot take it (key, credits, model not on, a cap, busy, or a mode it does not make): the next one tries.
        if (e.outOfCredits) await alertProviderOutOfCredits(e.message, ledgerFor(platform)).catch((error) => console.error("[generation] out-of-credits alert", error));
        console.warn(`[generation] ${platform} could not take ${asset.id} (${e.message.slice(0, 200)}); trying ${platforms[i + 1]}`);
      }
    }
  } catch (e) {
    if (e instanceof DeferJob) throw e;
    if (e instanceof GenerationProviderError && e.outOfCredits && billedTo === "platform") {
      await alertProviderOutOfCredits(e.message, ledgerFor(generationProviderName)).catch((error) => console.error("[generation] out-of-credits alert", error));
    }
    const retryable = e instanceof GenerationProviderError ? e.retryable : true;
    if (!retryable || finalAttempt) {
      console.error("[generation] could not submit", asset.id, e);
      await failGeneration(asset.id, e instanceof GenerationProviderError && e.outOfCredits ? `The ${serviceOf(asset.mediaType)} is out of capacity right now. Your credits were returned; please try again later.` : `The ${serviceOf(asset.mediaType)} could not take this request. Your credits were returned; please try again in a few minutes.`);
      return;
    }
    throw e; // the queue retries with backoff
  }
}

/** Worker step 2: check on the request, and finish or fail the asset. */
export async function pollGeneration(assetId: string, n: number): Promise<void> {
  const asset = await db.generatedAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== "GENERATING" || !asset.externalRequestId) return;

  // Counted from when it was cleared to render, not from when it joined the queue.
  const slotAt = (asset.metadata as { slotAt?: string } | null)?.slotAt;
  const renderingSince = slotAt ? new Date(slotAt).getTime() : asset.createdAt.getTime();
  if (Date.now() - renderingSince > GIVE_UP_AFTER_MS) {
    await failGeneration(asset.id, "The generation took too long and was stopped. Your credits were returned.");
    return;
  }

  let state;
  try {
    state = await (await providerForRequest(asset.externalRequestId, asset.organizationId)).status(asset.externalRequestId);
  } catch (e) {
    if (e instanceof GenerationProviderError && !e.retryable) {
      console.error("[generation] status check refused", asset.id, e);
      if (await retryRender(asset, `status check refused: ${(e as Error).message}`)) return;
      await failGeneration(asset.id, `The ${serviceOf(asset.mediaType)} stopped this generation. Your credits were returned; please try again.`);
      return;
    }
    await schedulePoll(asset, n + 1);
    return;
  }

  if (state.status === "queued" || state.status === "in_progress") {
    await schedulePoll(asset, n + 1);
    return;
  }
  if (state.status === "nsfw") {
    await failGeneration(asset.id, "The request was blocked by the content filter. Your credits were returned.");
    return;
  }
  if (state.status === "failed" || state.status === "canceled") {
    // The provider's own words are for support (kept on the asset), not for the person.
    const detail = (state.raw as { detail?: string; error?: string } | null)?.detail ?? (state.raw as { error?: string } | null)?.error;
    if (detail) await keepProviderDetail(asset.id, String(detail));
    console.warn(`[generation] provider ${state.status} ${asset.id} (${asset.model}): ${JSON.stringify(state.raw ?? null).slice(0, 400)}`);
    if (state.status === "failed" && (await retryRender(asset, `provider failed: ${detail ?? "no detail"}`))) return;
    await failGeneration(asset.id, "The model could not finish this one. Your credits were returned; try again, or reword the request.");
    return;
  }

  if (!state.url) {
    if (await retryRender(asset, "finished without a file")) return;
    await failGeneration(asset.id, "The generation finished without a file. Your credits were returned.");
    return;
  }

  let saved;
  try {
    saved = await saveFromUrl(
      state.url,
      `assets/${asset.organizationId}/${asset.id}`,
      asset.mediaType === "IMAGE" ? ".png" : ".mp4",
    );
  } catch (e) {
    // The file exists at the provider; try the download again shortly.
    if (n < 12) {
      await schedulePoll(asset, n + 1);
      return;
    }
    console.error("[generation] finished file not downloaded", asset.id, e);
    if (await retryRender(asset, "finished file not downloaded")) return;
    await failGeneration(asset.id, "The result was made but could not be saved. Your credits were returned; please try again.");
    return;
  }

  // A file that does not open is never shown or used: fetch it again, then render again, then refund.
  const check = await checkStoredMedia(saved.key, asset.mediaType === "IMAGE" ? "IMAGE" : "VIDEO");
  if (!check.ok) {
    console.warn(`[generation] saved file unusable ${asset.id}: ${check.reason}`);
    await removeStored(saved.key).catch(() => undefined);
    if (n < 6) {
      await schedulePoll(asset, n + 1);
      return;
    }
    if (await retryRender(asset, `saved file unusable: ${check.reason}`)) return;
    await failGeneration(asset.id, `The ${asset.mediaType === "IMAGE" ? "picture" : "video"} came back damaged and could not be opened. Your credits were returned; please try again.`);
    return;
  }

  // Every video carries the "Made with AI" label and AI metadata (/acceptable-use#labels).
  let aiLabelled = false;
  if (asset.mediaType === "VIDEO" && saved.key.toLowerCase().endsWith(".mp4")) {
    const size = await labelStoredVideo(saved.key);
    if (size !== null) {
      saved = { ...saved, bytes: size };
      aiLabelled = true;
    }
  }

  const won = await db.generatedAsset.updateMany({
    where: { id: asset.id, status: "GENERATING" },
    data: {
      status: "READY",
      url: state.url.startsWith("sim://") ? null : state.url,
      storageKey: saved.key,
      mimeType: saved.mimeType,
      fileSizeBytes: saved.bytes,
      readyAt: new Date(),
      ...(asset.mediaType === "VIDEO"
        ? { metadata: { ...((asset.metadata ?? {}) as Prisma.JsonObject), aiLabelled } as Prisma.InputJsonObject }
        : {}),
    },
  });
  if (won.count === 1) {
    // A picture made for a character or template is added to its pictures.
    await attachGeneratedPicture(asset.id).catch((error) => console.error("[generation] picture not attached", asset.id, error));
    if (asset.providerMilliCredits !== null) {
      await recordUsage({
        assetId: asset.id,
        organizationId: asset.organizationId,
        modelKey: asset.modelKey,
        milliCredits: asset.providerMilliCredits,
        usdMicros: asset.providerUsdMicros,
        note: state.url.startsWith("sim://") ? "simulator" : undefined,
      }).catch((error) => console.error("[generation] usage not recorded", error));
    } else if (isBytePlusRequest(asset.externalRequestId)) {
      // BytePlus has no estimate: the render costs its reported usage (tokens, or the picture) at the admin's rates.
      await recordBytePlusUsage(asset, state.raw).catch((error) => console.error("[generation] BytePlus usage not recorded", asset.id, error));
    }
    await audit({
      organizationId: asset.organizationId,
      userId: asset.createdById,
      action: "GENERATION_READY",
      entity: "GeneratedAsset",
      entityId: asset.id,
      changes: { bytes: saved.bytes, mimeType: saved.mimeType },
    });
  }
}

/** Books a finished BytePlus render to the BytePlus balance (once per asset) and keeps its cost on the asset. */
async function recordBytePlusUsage(asset: GeneratedAsset, raw: unknown): Promise<void> {
  const cost = bytePlusCost(asset.mediaType === "IMAGE" ? "IMAGE" : "VIDEO", readBytePlusUsage(raw), await getBytePlusPrices(), {
    resolution: asset.resolution,
    seconds: asset.durationSeconds,
  });
  if (cost.usdMicros <= 0) return;
  await db.generatedAsset.update({ where: { id: asset.id }, data: { providerUsdMicros: cost.usdMicros } });
  await recordUsage({
    ledger: "BYTEPLUS",
    assetId: asset.id,
    organizationId: asset.organizationId,
    modelKey: asset.modelKey,
    milliCredits: Math.max(1, usdMicrosToLedgerMilli(cost.usdMicros)),
    usdMicros: cost.usdMicros,
    note: cost.tokens !== null ? `${cost.tokens.toLocaleString("en-KE")} tokens${cost.estimated ? " (estimated from size and length)" : ""}` : "1 picture",
  });
}

/** A client-safe view of an asset: the file is always served through our route, never the provider URL. */
export function assetView(a: GeneratedAsset) {
  const md = (a.metadata ?? {}) as { mode?: string; userPrompt?: string; promptSource?: string; directorNote?: string; story?: string; script?: unknown; attachments?: unknown[]; slotAt?: string };
  const mode = md.mode ?? (a.mediaType === "IMAGE" ? "image" : "video");
  return {
    id: a.id,
    status: a.status,
    /** While generating: waiting for a free slot, cleared and starting, or rendering at the provider */
    stage: a.status !== "GENERATING" ? null : a.externalRequestId ? ("rendering" as const) : md.slotAt ? ("starting" as const) : ("queued" as const),
    mediaType: a.mediaType,
    mode,
    modelKey: a.modelKey,
    /** What was sent to the model (the director's rewrite once it has run) */
    prompt: a.prompt,
    /** The person's own words, when they differ from what was sent */
    userPrompt: md.userPrompt ?? null,
    /** director | composed | exact; null until the worker has picked it up */
    promptSource: (md.promptSource as "director" | "composed" | "exact" | undefined) ?? null,
    /** When the composed prompt was sent instead of the director's: why, in a few words */
    promptNote: md.promptSource === "composed" ? (md.directorNote ?? null) : null,
    /** The story style it was told in (src/lib/story-styles.ts), when the director ran or one was chosen */
    story: md.story ?? null,
    /** The video's script: the one the person approved, or the one the director wrote */
    script: a.mediaType === "VIDEO" ? cleanScript(md.script) : null,
    /** Files the person attached that were sent with it */
    attachedFiles: Array.isArray(md.attachments) ? md.attachments.length : 0,
    durationSeconds: a.durationSeconds,
    aspectRatio: a.aspectRatio,
    tokensCharged: a.tokensCharged,
    error: a.error,
    threadId: a.threadId,
    orderId: a.orderId,
    parentAssetId: a.parentAssetId,
    /** Finished, with a file a new generation can start from (src/lib/build-on.ts) */
    canDerive: a.status === "READY" && Boolean(a.url || a.storageKey),
    fileUrl: a.status === "READY" && a.storageKey ? `/api/content/assets/${a.id}/file` : null,
    downloadCount: a.downloadCount,
    createdAt: a.createdAt.toISOString(),
    readyAt: a.readyAt?.toISOString() ?? null,
  };
}
export type AssetView = ReturnType<typeof assetView>;
