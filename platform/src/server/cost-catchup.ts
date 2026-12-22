import "server-only";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { ASPECT_RATIOS, buildModelInput, FAMILIES, MODES, type AspectRatio, type GenerationMode, type ModelFamily } from "@/lib/generation-models";
import type { Principal } from "@/lib/rbac";

import { recordUsage } from "./ai-credits";
import { modelByKey } from "./ai-models";
import { providerForRequest } from "./higgsfield";

/**
 * Finished Higgsfield renders that never reduced the balance: their estimate could not be read when they
 * finished (Higgsfield answered some models with a price list in words). Each is priced now, from
 * Higgsfield's own estimate for the same model, length and size, and booked once, as usage dated now.
 */

/** The finished Higgsfield renders with no cost booked (BytePlus and simulator renders are not counted here). */
export async function missedRenders(take = 200) {
  const rows = await db.generatedAsset.findMany({
    where: {
      status: "READY",
      externalRequestId: { not: null },
      model: { not: "tari/film-assembly" },
      NOT: [{ externalRequestId: { startsWith: "sim_" } }, { externalRequestId: { startsWith: "bp" } }],
    },
    orderBy: { readyAt: "asc" },
    take: 2000,
    select: { id: true, organizationId: true, modelKey: true, model: true, mediaType: true, prompt: true, durationSeconds: true, aspectRatio: true, externalRequestId: true },
  });
  if (rows.length === 0) return [];
  const booked = new Set((await db.providerCreditLedger.findMany({ where: { assetId: { in: rows.map((r) => r.id) } }, select: { assetId: true } })).map((r) => r.assetId));
  return rows.filter((r) => !booked.has(r.id)).slice(0, take);
}

export async function chargeMissedRenders(principal: Principal, request?: Request): Promise<{ charged: number; skipped: number; credits: number; usd: number }> {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins correct the AI balance.");
  const rows = await missedRenders();
  let charged = 0;
  let skipped = 0;
  let milli = 0;
  let usdMicros = 0;
  for (const a of rows) {
    const mode: GenerationMode = a.mediaType === "IMAGE" ? "image" : "video";
    const model = await modelByKey(a.modelKey);
    const family: ModelFamily = model?.family ?? (mode === "image" ? "soul" : "seedance");
    // Priced as the plain kind (text to video, or a picture): the same rate per second or per picture.
    const endpoint = model?.endpoints[mode] ?? Object.values(model?.endpoints ?? {}).find(Boolean) ?? a.model;
    const aspect: AspectRatio = (ASPECT_RATIOS as readonly string[]).includes(a.aspectRatio ?? "") ? (a.aspectRatio as AspectRatio) : MODES[mode].defaultAspect;
    let input: Record<string, unknown>;
    try {
      input = buildModelInput(FAMILIES[family].modes.includes(mode) ? family : mode === "image" ? "soul" : "seedance", mode, {
        prompt: a.prompt.slice(0, 1500) || "video",
        seconds: mode === "video" ? (a.durationSeconds ?? undefined) : undefined,
        aspectRatio: aspect,
      });
    } catch {
      skipped++;
      continue;
    }
    const provider = await providerForRequest(a.externalRequestId!);
    const cost = await provider.estimate(endpoint, input, mode);
    if (!cost || cost.milliCredits <= 0) {
      skipped++;
      continue;
    }
    await db.generatedAsset.update({ where: { id: a.id }, data: { providerMilliCredits: cost.milliCredits, providerUsdMicros: cost.usdMicros } });
    const ok = await recordUsage({ assetId: a.id, organizationId: a.organizationId, modelKey: a.modelKey, milliCredits: cost.milliCredits, usdMicros: cost.usdMicros, note: "Charged later: its cost could not be read when it finished" });
    if (!ok) {
      skipped++;
      continue;
    }
    charged++;
    milli += cost.milliCredits;
    usdMicros += cost.usdMicros ?? 0;
  }
  await audit({ organizationId: null, userId: principal.userId, action: "AI_CREDITS_ADJUST", entity: "ProviderCreditLedger", changes: { catchUp: true, charged, skipped, milliCredits: milli, usdMicros }, request });
  return { charged, skipped, credits: milli / 1000, usd: usdMicros / 1_000_000 };
}
