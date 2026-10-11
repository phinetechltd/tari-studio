import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { Principal } from "@/lib/rbac";

/**
 * How many generations may render at the provider at once: across the whole
 * platform, and per catalogue model (each model is its own endpoint with its own
 * capacity). A generation that finds no free slot waits in the queue and is tried
 * again shortly; it is never failed for being busy. Set by a platform admin on
 * Platform admin -> Tasks & schedules. Plans separately limit how many each
 * organisation runs at once (src/server/generation.ts parallelLimit).
 *
 * A slot is held from the moment a generation is cleared to submit until it is
 * READY or FAILED (metadata.slotAt, then externalRequestId).
 */

const KEY = "generationLimits";
const CACHE_MS = 10_000;

export const generationLimitsSchema = z.object({
  /** Generations rendering at once across every model */
  maxRunning: z.number().int().min(1, "Allow at least one generation at a time.").max(200),
  /** For models without their own number */
  defaultPerModel: z.number().int().min(1).max(100),
  /** Per catalogue model key */
  perModel: z.record(z.string().trim().min(1).max(64), z.number().int().min(1).max(100)).default({}),
});
export type GenerationLimits = z.infer<typeof generationLimitsSchema>;

/** Until a platform admin saves limits: GENERATION_MAX_RUNNING / GENERATION_MAX_PER_MODEL, else 12 and 4. */
export const DEFAULT_GENERATION_LIMITS: GenerationLimits = {
  maxRunning: Math.max(1, Number(process.env.GENERATION_MAX_RUNNING) || 12),
  defaultPerModel: Math.max(1, Number(process.env.GENERATION_MAX_PER_MODEL) || 4),
  perModel: {},
};

/**
 * A slot taken longer ago than this no longer counts: generations are given up after 30 minutes
 * at the provider, so anything older is stuck (a lost poll, a provider that never answered) and
 * must not block everyone else.
 */
export const SLOT_MAX_AGE_MS = 45 * 60_000;
const slotCutoff = () => new Date(Date.now() - SLOT_MAX_AGE_MS);

let cache: { at: number; limits: GenerationLimits } | null = null;

export async function generationLimits(): Promise<GenerationLimits> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.limits;
  let limits = DEFAULT_GENERATION_LIMITS;
  try {
    const row = await db.platformSetting.findUnique({ where: { key: KEY } });
    if (row?.value) limits = generationLimitsSchema.parse(JSON.parse(row.value));
  } catch {
    limits = DEFAULT_GENERATION_LIMITS;
  }
  cache = { at: Date.now(), limits };
  return limits;
}

export function forgetGenerationLimits(): void {
  cache = null;
}

export async function saveGenerationLimits(principal: Principal, raw: unknown, request?: Request): Promise<GenerationLimits> {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins change how many generations run at once.");
  const next = generationLimitsSchema.parse(raw);
  const before = await generationLimits();
  await db.platformSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: JSON.stringify(next), updatedById: principal.userId },
    update: { value: JSON.stringify(next), cipherText: null, iv: null, authTag: null, updatedById: principal.userId },
  });
  forgetGenerationLimits();
  await audit({ organizationId: null, userId: principal.userId, action: "QUEUE_LIMITS_UPDATE", entity: "PlatformSetting", entityId: KEY, changes: { before, after: next }, request });
  return next;
}

export const capFor = (limits: GenerationLimits, modelKey: string | null): number => (modelKey ? (limits.perModel[modelKey] ?? limits.defaultPerModel) : limits.defaultPerModel);

/** Generations holding a slot now (cleared to submit, or rendering), in total and per model. */
export async function slotsInUse(): Promise<{ total: number; byModel: Record<string, number> }> {
  const rows = await db.$queryRaw<Array<{ modelKey: string | null; n: bigint }>>`
    SELECT "modelKey", count(*) AS n FROM "GeneratedAsset"
     WHERE "status" = 'GENERATING' AND ("externalRequestId" IS NOT NULL OR ("metadata" ? 'slotAt'))
       AND COALESCE(("metadata"->>'slotAt')::timestamp, "createdAt") > ${slotCutoff()}
     GROUP BY "modelKey"
  `;
  const byModel: Record<string, number> = {};
  let total = 0;
  for (const r of rows) {
    const n = Number(r.n);
    total += n;
    if (r.modelKey) byModel[r.modelKey] = n;
  }
  return { total, byModel };
}

export type SlotResult = { ok: true } | { ok: false; reason: "platform" | "model"; inUse: number; cap: number };

/**
 * Takes a slot for a generation, or says why it must wait. Serialised with a
 * transaction-scoped advisory lock, so two workers can never both take the last
 * free slot of a model.
 */
export async function reserveSlot(assetId: string, modelKey: string | null): Promise<SlotResult> {
  const limits = await generationLimits();
  const cap = capFor(limits, modelKey);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext('generation-slots'))`;
    const [row] = await tx.$queryRaw<Array<{ total: bigint; model: bigint }>>`
      SELECT count(*) AS total, count(*) FILTER (WHERE "modelKey" = ${modelKey}) AS model
        FROM "GeneratedAsset"
       WHERE "status" = 'GENERATING' AND "id" <> ${assetId}
         AND ("externalRequestId" IS NOT NULL OR ("metadata" ? 'slotAt'))
         AND COALESCE(("metadata"->>'slotAt')::timestamp, "createdAt") > ${slotCutoff()}
    `;
    const total = Number(row?.total ?? 0);
    const model = Number(row?.model ?? 0);
    if (total >= limits.maxRunning) return { ok: false, reason: "platform", inUse: total, cap: limits.maxRunning } as const;
    if (model >= cap) return { ok: false, reason: "model", inUse: model, cap } as const;
    await tx.$executeRaw`
      UPDATE "GeneratedAsset"
         SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{slotAt}', to_jsonb(${new Date().toISOString()}::text))
       WHERE "id" = ${assetId}
    `;
    return { ok: true } as const;
  });
}
