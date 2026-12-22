import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { ASPECT_RATIOS, FAMILIES, type GenerationMode } from "@/lib/generation-models";
import { formatKES } from "@/lib/money";
import { creditsToCents } from "@/lib/pricing";
import { languageOf, studioChoicesSchema } from "@/lib/prompt-recipes";
import type { Principal } from "@/lib/rbac";

import { modelsForMode, resolveModel } from "./ai-models";
import { MAX_BRAND_ATTACHMENTS } from "./brand-profile";
import { MAX_CHARACTER_IMAGES } from "./characters";
import { wallet } from "./credits";
import { assetView, creditsFor, parallelLimit, requestGeneration } from "./generation";
import { getPricing } from "./pricing-store";
import { QUALITY_CLAUSE } from "./prompt-context";
import type { StoredAttachment } from "./studio-attachments";
import { editableTemplate, MAX_TEMPLATE_IMAGES } from "./templates";

/**
 * "Create image" on a character, a template or a brand. The person describes the
 * picture, sees what it will cost, and accepts or cancels; nothing is charged
 * before they accept. Each picture is a normal generation (credits, the prompt
 * director, the media library) that, once finished, is added to the character's
 * or template's pictures (src/server/picture-attach.ts).
 *
 * A character with pictures keeps its look: they go to the model as references
 * ("from your pictures"), so the same face and clothes come back.
 */

export const aiPictureSchema = z.object({
  prompt: z.string().trim().min(3, "Describe the picture in a few words.").max(1000, "Keep the description under 1,000 characters."),
  count: z.number().int().min(1).max(4).default(1),
  aspectRatio: z.enum(ASPECT_RATIOS).default("1:1"),
  /** Use the pictures it already has as references (keeps a character's look) */
  useCurrent: z.boolean().default(true),
  /** The language of any words in the picture */
  language: studioChoicesSchema.shape.language,
  modelKey: z.string().max(64).nullable().optional(),
  /** false: return the cost only; true: the person accepted it, so make the pictures */
  confirm: z.boolean().default(false),
});
export type AiPictureInput = z.infer<typeof aiPictureSchema>;

export type PictureTargetKind = "character" | "template" | "brand";

export interface AiPictureQuote {
  count: number;
  /** Asked for, before the room left and the plan's parallel jobs were counted */
  asked: number;
  mode: GenerationMode;
  model: { key: string; label: string };
  creditsEach: number;
  credits: number;
  /** The credits' value at the pay-as-you-go rate, formatted */
  value: string;
  balance: number;
  unmetered: boolean;
  enough: boolean;
  /** Pictures sent as references (a character's current pictures) */
  references: number;
  /** Why fewer than asked will be made, or why the current pictures are not used */
  notes: string[];
}

interface Target {
  kind: PictureTargetKind;
  id: string;
  organizationId: string;
  name: string;
  description: string;
  brandId: string | null;
  images: Array<{ storageKey: string; mimeType: string }>;
  max: number;
  platform: boolean;
}

async function targetFor(principal: Principal, kind: PictureTargetKind, id: string): Promise<Target> {
  const organizationId = principal.organizationId;
  if (!organizationId) throw new ApiError(422, "VALIDATION_FAILED", "Pictures are paid for from an organisation's credits. Open this from an organisation account.");
  if (kind === "character") {
    const c = await db.character.findFirst({
      where: { id, organizationId },
      include: { images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { storageKey: true, mimeType: true } } },
    });
    if (!c) throw new ApiError(404, "NOT_FOUND", "Character not found.");
    if (c.archivedAt) throw new ApiError(409, "CONFLICT", "This character is archived. Restore it first.");
    return { kind, id: c.id, organizationId, name: c.name, description: c.description, brandId: c.brandId, images: c.images, max: MAX_CHARACTER_IMAGES, platform: false };
  }
  if (kind === "brand") {
    // A brand's pictures (its logo, cover and kept pictures) guide new ones; documents are never sent.
    const b = await db.brand.findFirst({
      where: { id, organizationId },
      include: { attachments: { where: { kind: "IMAGE" }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { storageKey: true, mimeType: true } } },
    });
    if (!b) throw new ApiError(404, "NOT_FOUND", "Brand not found.");
    if (b.status !== "ACTIVE") throw new ApiError(409, "CONFLICT", "This brand is archived. Restore it first.");
    const g = (b.guidelines ?? {}) as Record<string, unknown>;
    const about = [b.slogan && `Slogan: ${b.slogan}`, typeof g.voice === "string" && g.voice && `Voice: ${g.voice}`, typeof g.colors === "string" && g.colors && `Colours: ${g.colors}`].filter(Boolean).join(". ");
    const own = [b.logoKey, b.coverImageKey].filter((k): k is string => Boolean(k)).map((k) => ({ storageKey: k, mimeType: k.endsWith(".jpg") ? "image/jpeg" : k.endsWith(".webp") ? "image/webp" : "image/png" }));
    return { kind, id: b.id, organizationId, name: b.name, description: about, brandId: b.id, images: [...own, ...b.attachments], max: MAX_BRAND_ATTACHMENTS, platform: false };
  }
  // The template editor's own rule: an organisation's template, or a platform template for a platform admin.
  const t = await editableTemplate(principal, id);
  const images = await db.templateImage.findMany({ where: { templateId: t.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { storageKey: true, mimeType: true, sourceOwned: true } });
  return {
    kind,
    id: t.id,
    organizationId,
    name: t.title,
    description: t.description,
    brandId: null,
    // Only pictures the organisation owns are sent to a model (never someone else's Pinterest pin).
    images: images.filter((i) => i.sourceOwned),
    max: MAX_TEMPLATE_IMAGES,
    platform: t.organizationId === null,
  };
}

async function plan(target: Target, input: AiPictureInput): Promise<AiPictureQuote & { refs: StoredAttachment[] }> {
  const notes: string[] = [];
  const room = target.max - (await countImages(target));
  if (room <= 0) {
    throw new ApiError(409, "CONFLICT", `This ${target.kind} already has ${target.max} pictures. Remove one to make room.`);
  }
  // A character's pictures keep its look; a template's own pictures guide the style.
  let mode: GenerationMode = "image";
  if (input.useCurrent && target.images.length > 0) {
    if ((await modelsForMode("image-edit")).length > 0) mode = "image-edit";
    else notes.push("No model that works from pictures is switched on, so the current pictures are not used.");
  }
  const model = await resolveModel(mode, input.modelKey);
  const limit = FAMILIES[model.family].refs?.images ?? 0;
  const refs: StoredAttachment[] = mode === "image-edit" ? target.images.slice(0, limit).map((i) => ({ key: i.storageKey, mimeType: i.mimeType, kind: "IMAGE" })) : [];

  const pricing = await getPricing();
  let count = Math.min(input.count, room);
  if (count < input.count) notes.push(`There is room for ${room} more picture${room === 1 ? "" : "s"}.`);
  const parallel = await parallelLimit(target.organizationId, pricing);
  if (parallel !== null) {
    const running = await db.generatedAsset.count({ where: { organizationId: target.organizationId, status: "GENERATING" } });
    const free = Math.max(0, parallel - running);
    if (free === 0) throw new ApiError(429, "PARALLEL_LIMIT", `Your plan runs ${parallel} generation${parallel === 1 ? "" : "s"} at a time. Wait for one to finish, then try again.`);
    if (free < count) {
      notes.push(`Your plan makes ${free} at a time, so ${free} ${free === 1 ? "is" : "are"} made now.`);
      count = free;
    }
  }
  const creditsEach = creditsFor(pricing, mode, undefined, model);
  const credits = creditsEach * count;
  const w = await wallet(target.organizationId);
  return {
    count,
    asked: input.count,
    mode,
    model: { key: model.key, label: model.label },
    creditsEach,
    credits,
    value: formatKES(creditsToCents(pricing, credits)),
    balance: w.credits,
    unmetered: w.unmetered,
    enough: w.unmetered || w.credits >= credits,
    references: refs.length,
    notes,
    refs,
  };
}

async function countImages(target: Target): Promise<number> {
  if (target.kind === "brand") return db.brandAttachment.count({ where: { brandId: target.id } });
  return target.kind === "character"
    ? db.characterImage.count({ where: { characterId: target.id } })
    : db.templateImage.count({ where: { templateId: target.id } });
}

/** The words sent when the director is off: the request, who or what it is for, and the quality asks. */
function pictureWords(target: Target, input: AiPictureInput): string {
  const lang = languageOf(input.language);
  const about =
    target.kind === "character"
      ? `Character ${target.name}${target.description ? `: ${target.description.replace(/[.\s]+$/, "")}` : ""}. The same person in every picture.`
      : target.kind === "brand"
        ? `For the brand ${target.name}${target.description ? ` (${target.description.replace(/[.\s]+$/, "").slice(0, 300)})` : ""}, in its colours and style.`
        : `For the template "${target.name}"${target.description ? `: ${target.description.replace(/[.\s]+$/, "").slice(0, 300)}` : ""}.`;
  const words = lang ? ` Any words in the picture are in ${lang.label}.` : "";
  return `${input.prompt.replace(/[.\s]+$/, "")}. ${about}${words} ${QUALITY_CLAUSE}`.slice(0, 2000);
}

/**
 * Without `confirm`: what the pictures will cost (nothing is charged). With `confirm`: makes them,
 * each charged as it is queued, and returns the generations to follow.
 */
export async function aiPictures(principal: Principal, kind: PictureTargetKind, id: string, input: AiPictureInput, request?: Request) {
  const target = await targetFor(principal, kind, id);
  const { refs, ...quote } = await plan(target, input);
  if (!input.confirm) return { quote, assets: [] };
  if (!quote.enough) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", `This needs ${quote.credits} credits; you have ${quote.balance}. Top up to continue.`, { needed: quote.credits, balance: quote.balance });
  }
  const assets = [];
  for (let i = 0; i < quote.count; i++) {
    const asset = await requestGeneration({
      organizationId: target.organizationId,
      userId: principal.userId,
      mode: quote.mode,
      prompt: pictureWords(target, input),
      aspectRatio: input.aspectRatio,
      brandId: target.brandId,
      modelKey: quote.model.key,
      userPrompt: input.prompt,
      choices: input.language ? { language: input.language } : null,
      context: {
        characterIds: target.kind === "character" ? [target.id] : [],
        // The director reads the template through attachTo, drafts included.
        templateId: null,
        brandId: target.brandId,
      },
      attachments: refs,
      // A brand picture follows the Studio's own recipe; characters and templates have their own.
      purpose: target.kind === "brand" ? "studio" : target.kind,
      attachTo: { kind: target.kind, id: target.id, ...(target.platform ? { platform: true } : {}) },
    });
    assets.push(assetView(asset));
  }
  await audit({
    organizationId: target.organizationId,
    userId: principal.userId,
    action: "AI_GENERATE",
    entity: target.kind === "character" ? "Character" : target.kind === "brand" ? "Brand" : "Template",
    entityId: target.id,
    changes: { pictures: assets.length, for: target.kind, credits: quote.credits, model: quote.model.key },
    request,
  });
  return { quote, assets };
}

/** The AI pictures made for a character or template in the last day, newest first, for the editor to follow. */
export async function aiPictureStatus(principal: Principal, kind: PictureTargetKind, id: string) {
  const target = await targetFor(principal, kind, id);
  const rows = await db.generatedAsset.findMany({
    where: {
      organizationId: target.organizationId,
      createdAt: { gte: new Date(Date.now() - 24 * 3600_000) },
      metadata: { path: ["attachTo", "id"], equals: target.id },
    },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
  return rows.map((a) => {
    const v = assetView(a);
    return { id: v.id, status: v.status, error: v.error, fileUrl: v.fileUrl, createdAt: v.createdAt };
  });
}
