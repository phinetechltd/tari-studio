import "server-only";

import type { GeneratedAsset, Prisma } from "@prisma/client";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { FAMILIES, MODES, type AspectRatio, type GenerationMode, type ModelFamily } from "@/lib/generation-models";
import { cleanScript, directorInput, directorSystem, parseDirectorReply, parseScriptReply, scriptWriterSystem, studioChoicesSchema, targetLength, type DirectorBrief, type StudioChoices, type VideoScript } from "@/lib/prompt-recipes";
import { countAttachments } from "@/lib/studio-routing";

import { generateInternal } from "./ai";
import { modelByKey } from "./ai-models";
import { notesForPrompt } from "./brand-memory";
import { promptFacts } from "./prompt-context";
import { briefText } from "./studio-attachments";

/**
 * The prompt director: before a generation is sent, a text model rewrites the
 * person's idea into a production prompt for the model that will make it,
 * using the brand, product, characters, template, Studio choices, what the
 * Studio has learned about the brand, and this project's earlier requests
 * (src/lib/prompt-recipes.ts holds its instructions).
 *
 * It runs in the worker (content.generate), so Generate stays instant, and it
 * never blocks a generation: when it is switched off ("my exact words"), not
 * configured, slow or unusable, the deterministic prompt that was composed at
 * request time is sent. It runs once per asset; a retried job reuses the result.
 * It is free to the organisation (src/lib/ai-models.ts ALLOWANCE_EXEMPT_FEATURES).
 */

/** What generation keeps in an asset's metadata about its prompt. */
export interface AssetPromptMeta {
  mode?: GenerationMode;
  templateId?: string;
  brandId?: string;
  productId?: string;
  characterIds?: string[];
  startImage?: { source: string; id: string };
  /** The person's own words */
  userPrompt?: string;
  choices?: StudioChoices;
  /** For "Improve": the result being improved and what to change */
  revision?: { fromAssetId: string; change: string };
  /** What was composed at request time (kept once the director replaces asset.prompt) */
  composedPrompt?: string;
  /** Where the prompt that was sent came from */
  promptSource?: "director" | "composed" | "exact";
  directedAt?: string;
  directorModel?: string;
  /** Why the composed prompt was sent instead (short, for support) */
  directorNote?: string;
  /** The story style the director told it in (src/lib/story-styles.ts), chosen or picked */
  story?: string;
  /** Files the person attached (see studio-attachments.ts) */
  attachments?: Array<{ key: string; mimeType: string; kind: "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT"; durationSeconds?: number | null; role?: "style" }>;
  /** The video's script: the one the person approved, or the one the director wrote */
  script?: VideoScript;
  /** A picture made for a character's or template's pictures */
  purpose?: "character" | "template";
  attachTo?: { kind: "character" | "template"; id: string; platform?: boolean };
}

/**
 * Reasoning models (NVIDIA's Nemotron) take about 40 s for a picture's prompt and longer when they also
 * write a video's script; renders take minutes, so this wait is affordable. It runs in the worker.
 */
const DIRECTOR_TIMEOUT_MS = { IMAGE: 100_000, VIDEO: 160_000 } as const;
/** /script runs in the worker too (studio.script), so the person's request never waits on it. */
const SCRIPT_TIMEOUT_MS = 150_000;
const PREVIOUS_IN_SESSION = 6;

export function promptMetaOf(asset: Pick<GeneratedAsset, "metadata">): AssetPromptMeta {
  const md = asset.metadata;
  return md && typeof md === "object" && !Array.isArray(md) ? (md as AssetPromptMeta) : {};
}

function outcomeOf(a: { status: string; error: string | null }, feedback: { rating: string | null; reasons: string[] } | undefined): string {
  if (a.status === "FAILED") return `failed${a.error ? `: ${a.error.slice(0, 80)}` : ""}`;
  if (a.status !== "READY") return "still being made";
  if (!feedback?.rating) return "made";
  return `made; the person rated it ${feedback.rating === "UP" ? "up" : "down"}${feedback.reasons.length ? ` (${feedback.reasons.join(", ")})` : ""}`;
}

/** Everything the director is told about one asset's request, from the organisation's own records. */
/** The attachment counts, with how many of the pictures only show a style (when any do). */
function withStyles<T extends object>(counts: T, styles: number): T & { styles?: number } {
  return styles ? { ...counts, styles } : counts;
}

/** The text of the PDF briefs attached to a request (read on upload), for the director. */
async function briefsOf(attachments: ReadonlyArray<{ key: string; kind: string }> | undefined): Promise<Array<{ name: string; text: string }> | null> {
  const docs = (attachments ?? []).filter((a) => a.kind === "DOCUMENT");
  if (!docs.length) return null;
  const texts = await Promise.all(docs.map((d) => briefText(d.key)));
  const out = texts.flatMap((text, i) => (text ? [{ name: `Brief ${i + 1}`, text }] : []));
  return out.length ? out : null;
}

export async function directorBrief(asset: GeneratedAsset): Promise<DirectorBrief> {
  const meta = promptMetaOf(asset);
  const mode: GenerationMode = meta.mode ?? (asset.mediaType === "IMAGE" ? "image" : "video");
  const family: ModelFamily = (await modelByKey(asset.modelKey))?.family ?? (MODES[mode].media === "IMAGE" ? "soul" : "seedance");
  const organizationId = asset.organizationId;
  const choices = studioChoicesSchema.safeParse(meta.choices ?? {});
  // The Improve flow's words carry "Changes requested: …"; the change goes to the director on its own.
  const words = meta.userPrompt ?? asset.prompt;
  const idea = (meta.revision ? words.replace(/\s*Changes requested:.*$/s, "").replace(/[.\s]+$/, "") : words).trim() || asset.prompt;

  const [facts, memory, thread, previous, revisionOf, forTemplate] = await Promise.all([
    promptFacts(organizationId, {
      mode,
      prompt: idea,
      templateId: meta.templateId,
      brandId: meta.brandId ?? asset.brandId,
      productId: meta.productId,
      characterIds: meta.characterIds,
    }),
    notesForPrompt(organizationId, meta.brandId ?? asset.brandId),
    asset.threadId ? db.studioThread.findFirst({ where: { id: asset.threadId, organizationId }, select: { memory: true } }) : null,
    asset.threadId
      ? db.generatedAsset.findMany({
          where: { organizationId, threadId: asset.threadId, id: { not: asset.id }, createdAt: { lte: asset.createdAt } },
          orderBy: { createdAt: "desc" },
          take: PREVIOUS_IN_SESSION,
          select: { id: true, prompt: true, status: true, error: true, metadata: true, feedback: { select: { rating: true, reasons: true }, take: 1, orderBy: { updatedAt: "desc" } } },
        })
      : [],
    meta.revision?.fromAssetId ? db.generatedAsset.findFirst({ where: { id: meta.revision.fromAssetId, organizationId }, select: { prompt: true } }) : null,
    // A picture for a template that is still a draft (or a platform template): the template it is for, read directly.
    meta.attachTo?.kind === "template" && !meta.templateId
      ? db.template.findFirst({ where: { id: meta.attachTo.id, organizationId: meta.attachTo.platform ? null : organizationId }, select: { title: true, description: true, promptHint: true } })
      : null,
  ]);
  const template = facts.template
    ? { title: facts.template.title, text: facts.template.text }
    : forTemplate
      ? { title: forTemplate.title, text: (forTemplate.promptHint?.trim() || forTemplate.description.trim()).slice(0, 1500) }
      : null;

  return {
    mode,
    family,
    seconds: MODES[mode].media === "VIDEO" ? (asset.durationSeconds ?? 5) : null,
    aspectRatio: (asset.aspectRatio ?? MODES[mode].defaultAspect) as AspectRatio,
    startFrame: mode === "animate" || mode === "extend" || Boolean(meta.startImage),
    modelKey: asset.modelKey,
    purpose: meta.purpose ?? "studio",
    script: meta.script ? cleanScript(meta.script) : null,
    attachments: meta.attachments?.length ? withStyles(countAttachments(meta.attachments), meta.attachments.filter((a) => a.role === "style").length) : null,
    documents: await briefsOf(meta.attachments),
    idea,
    revision: meta.revision && revisionOf ? { change: meta.revision.change, previousPrompt: revisionOf.prompt } : null,
    brand: facts.brand,
    brandMemory: memory,
    product: facts.product,
    characters: facts.characters,
    template,
    choices: choices.success ? choices.data : null,
    session: {
      notes: thread?.memory ?? null,
      previous: previous.map((p) => ({
        idea: promptMetaOf(p).userPrompt ?? p.prompt,
        prompt: p.prompt,
        outcome: outcomeOf(p, p.feedback[0]),
      })),
    },
  };
}

async function saveMeta(asset: GeneratedAsset, patch: Partial<AssetPromptMeta>, prompt?: string): Promise<void> {
  const metadata = { ...promptMetaOf(asset), ...patch } as Prisma.InputJsonValue;
  await db.generatedAsset.update({ where: { id: asset.id }, data: { metadata, ...(prompt ? { prompt } : {}) } });
}

/**
 * Worker step before submitting: decides the prompt that is sent and records
 * where it came from. Returns the prompt to send.
 */
export async function directAssetPrompt(asset: GeneratedAsset): Promise<string> {
  const meta = promptMetaOf(asset);
  if (meta.directedAt) return asset.prompt;
  const directedAt = new Date().toISOString();
  if (meta.choices?.exact) {
    await saveMeta(asset, { promptSource: "exact", directedAt });
    return asset.prompt;
  }

  const fallback = async (note: string, cause?: unknown) => {
    // Said out loud: a silent fallback once hid a misconfigured provider for weeks.
    const detail = cause instanceof Error ? `${cause.name}: ${(cause as { failureDetail?: string }).failureDetail ?? cause.message}` : "";
    console.warn(`[director] composed prompt sent for ${asset.id}: ${note}`, detail);
    await saveMeta(asset, { promptSource: "composed", directedAt, directorNote: note.slice(0, 200) });
    return asset.prompt;
  };

  let brief: DirectorBrief;
  try {
    brief = await directorBrief(asset);
  } catch (error) {
    console.error("[director] brief failed", asset.id, error);
    return fallback("The request's context could not be read.");
  }

  try {
    const result = await generateInternal(asset.organizationId, directorInput(brief), {
      feature: "prompt_director",
      system: directorSystem(brief),
      tier: "standard",
      // Reasoning models spend most of this thinking before they answer; the answer itself is under 1,000.
      maxTokens: 9000,
      // The answer is JSON that must arrive whole: no thinking where the model takes the switch.
      thinking: false,
      brandId: asset.brandId,
      timeoutMs: DIRECTOR_TIMEOUT_MS[MODES[brief.mode].media],
    });
    const reply = parseDirectorReply(result.text, Math.min(FAMILIES[brief.family].maxPrompt ?? 2000, targetLength(brief.mode)), brief.seconds);
    if (!reply) {
      console.warn(`[director] unusable answer from ${result.model} for ${asset.id} (${result.text.length} chars): ${result.text.replace(/\s+/g, " ").slice(0, 400)}`);
      return fallback(`The director's answer was not usable (${result.model}, ${result.text.length} chars).`);
    }
    // The script the person approved stays; otherwise the one the director wrote is kept with the result.
    const script = brief.script ?? reply.script ?? undefined;
    const story = brief.choices?.story ?? reply.story ?? undefined;
    await saveMeta(asset, { promptSource: "director", directedAt, directorModel: result.model, composedPrompt: asset.prompt, ...(script ? { script } : {}), ...(story ? { story } : {}) }, reply.prompt);
    if (asset.threadId && reply.sessionNotes) {
      await db.studioThread.updateMany({ where: { id: asset.threadId, organizationId: asset.organizationId }, data: { memory: reply.sessionNotes } });
    }
    return reply.prompt;
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    const message = error instanceof Error ? error.message : String(error);
    return fallback(
      name === "AiNotConfiguredError"
        ? "No AI provider is configured."
        : name === "AiRefusedError"
          ? "The model declined to rewrite this prompt."
          : name === "AiUnavailableError"
            ? `The AI did not answer: ${message.slice(0, 120)}`
            : `The director failed: ${message.slice(0, 120)}`,
      error,
    );
  }
}

/**
 * The Studio's /script: the director writes a short ad script from a brief, using the same
 * brand, product, character, template and language as a generation, before anything is made
 * or charged. The person reads it, then makes the video from it. Free, like the director.
 */
export async function writeScript(
  organizationId: string,
  input: {
    brief: string;
    seconds: number;
    choices?: StudioChoices | null;
    brandId?: string | null;
    productId?: string | null;
    templateId?: string | null;
    characterIds?: string[];
    modelKey?: string | null;
    threadId?: string | null;
  },
): Promise<VideoScript> {
  const model = input.modelKey ? await modelByKey(input.modelKey) : null;
  const family: ModelFamily = model && FAMILIES[model.family].media === "VIDEO" ? model.family : "seedance";
  const [facts, memory, thread] = await Promise.all([
    promptFacts(organizationId, { mode: "video", prompt: input.brief, brandId: input.brandId, productId: input.productId, templateId: input.templateId, characterIds: input.characterIds }),
    notesForPrompt(organizationId, input.brandId),
    input.threadId ? db.studioThread.findFirst({ where: { id: input.threadId, organizationId }, select: { memory: true } }) : null,
  ]);
  const brief: DirectorBrief = {
    mode: "video",
    family,
    seconds: input.seconds,
    aspectRatio: "9:16",
    startFrame: false,
    idea: input.brief,
    brand: facts.brand,
    brandMemory: memory,
    product: facts.product,
    characters: facts.characters,
    template: facts.template ? { title: facts.template.title, text: facts.template.text } : null,
    choices: input.choices ?? null,
    session: { notes: thread?.memory ?? null, previous: [] },
    modelKey: input.modelKey ?? null,
  };
  let text: string;
  try {
    const result = await generateInternal(organizationId, directorInput(brief), {
      feature: "prompt_director",
      system: scriptWriterSystem(brief),
      tier: "standard",
      maxTokens: 9000,
      thinking: false,
      brandId: input.brandId ?? null,
      timeoutMs: SCRIPT_TIMEOUT_MS,
    });
    text = result.text;
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    throw new ApiError(503, "AI_UNAVAILABLE", name === "AiNotConfiguredError" ? "The script writer needs an AI provider. Ask your platform admin to set one up." : "The script writer did not answer in time. Try again in a moment.");
  }
  const script = parseScriptReply(text, input.seconds);
  if (!script) throw new ApiError(502, "AI_REFUSED", "The script writer's answer could not be used. Try again, or describe the ad in a little more detail.");
  return script;
}
