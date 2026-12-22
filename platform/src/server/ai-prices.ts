import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import type { Price } from "@/lib/ai-models";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { Principal } from "@/lib/rbac";

/**
 * Prices for text models that have no list price in src/lib/ai-models.ts (the
 * NVIDIA-hosted models, for one), set by a platform admin in US$ per million
 * tokens. Without one, a model's calls are metered at $0 and shown as unpriced,
 * so the AI allowance and budgets would never see them. Applies to new calls only.
 */

const KEY = "aiTextPrices";
const CACHE_MS = 10_000;

const entry = z.object({
  inputUsdPerMTok: z.number().min(0).max(1000),
  outputUsdPerMTok: z.number().min(0).max(1000),
});
export const textPricesSchema = z
  .record(z.string().trim().min(1).max(120), entry)
  .refine((r) => Object.keys(r).length <= 50, "Set prices for at most 50 models.");
export type TextPricesInput = z.infer<typeof textPricesSchema>;

let cache: { at: number; prices: Record<string, Price>; raw: TextPricesInput } | null = null;

async function load(): Promise<{ prices: Record<string, Price>; raw: TextPricesInput }> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const row = await db.platformSetting.findUnique({ where: { key: KEY } });
  let raw: TextPricesInput = {};
  try {
    raw = row?.value ? textPricesSchema.parse(JSON.parse(row.value)) : {};
  } catch {
    raw = {};
  }
  const prices = Object.fromEntries(
    Object.entries(raw).map(([model, p]) => [model, { inputPerMTok: Math.round(p.inputUsdPerMTok * 1_000_000), outputPerMTok: Math.round(p.outputUsdPerMTok * 1_000_000) }]),
  );
  cache = { at: Date.now(), prices, raw };
  return cache;
}

/** The admin's prices, in the micro-dollars per million tokens that costMicros() takes. Never throws. */
export async function textPriceOverrides(): Promise<Record<string, Price>> {
  try {
    return (await load()).prices;
  } catch {
    return {};
  }
}

/** The admin's prices as entered (US$ per million tokens), for the form. */
export async function textPricesRaw(): Promise<TextPricesInput> {
  return (await load()).raw;
}

export async function saveTextPrices(principal: Principal, raw: unknown, request?: Request): Promise<TextPricesInput> {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins set AI prices.");
  const next = textPricesSchema.parse(raw);
  const before = await textPricesRaw();
  await db.platformSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: JSON.stringify(next), updatedById: principal.userId },
    update: { value: JSON.stringify(next), cipherText: null, iv: null, authTag: null, updatedById: principal.userId },
  });
  cache = null;
  await audit({ organizationId: null, userId: principal.userId, action: "AI_BUDGET_UPDATE", entity: "PlatformSetting", entityId: KEY, changes: { before, after: next }, request });
  return next;
}
