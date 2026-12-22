import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db, type Tx } from "@/lib/db";
import { DEFAULT_BYTEPLUS_PRICES, formatLedger, LEDGER_KEYS, LEDGERS, type BytePlusPrices, type LedgerKey } from "@/lib/provider-ledgers";
import type { Principal } from "@/lib/rbac";

import { notify } from "./notify";

/**
 * The platform's own AI spend.
 *
 * Higgsfield has no balance API, so the balance is kept here: an admin records
 * each top-up (credits expire a year after purchase), every completed
 * generation writes what the provider charged (from its estimate endpoint), and
 * an adjustment brings the figure back in line with console.higgsfield.ai.
 * Usage draws down the oldest top-up first, so an expiry writes off only what
 * was really left. Text AI (Claude, NVIDIA) is metered per call in AiUsage.
 *
 * BytePlus (src/lib/provider-ledgers.ts) keeps its own balance in the same table, in US dollars:
 * top-ups do not lapse, and each finished render costs its reported usage at the rates the admin
 * set. Every function takes the ledger; Higgsfield is the default, as before.
 *
 * Budgets only warn. Running past a budget, or out of credits, alerts the
 * platform admins; it never stops customers generating.
 */

export const PROVIDER: LedgerKey = "HIGGSFIELD";
const BYTEPLUS_PRICES_KEY = "bytePlusPrices";
const BUDGET_KEY = "aiBudget";
const DAY = 86_400_000;
/** Higgsfield: "credits expire one year after they are added". */
const TOPUP_LIFETIME_MS = 365 * DAY;

/** Start of the current month in East Africa time (UTC+3, no daylight saving). */
export function monthStartEAT(now = new Date()): Date {
  const eat = new Date(now.getTime() + 3 * 3_600_000);
  return new Date(Date.UTC(eat.getUTCFullYear(), eat.getUTCMonth(), 1) - 3 * 3_600_000);
}

/** "2026-10" for the month an instant falls in, East Africa time. */
export function monthKeyEAT(now = new Date()): string {
  const eat = new Date(now.getTime() + 3 * 3_600_000);
  return `${eat.getUTCFullYear()}-${String(eat.getUTCMonth() + 1).padStart(2, "0")}`;
}

const toMilli = (credits: number) => Math.round(credits * 1000);
/** Thousandths to credits; never "-0" (a negated zero sum). */
export const fromMilli = (milli: number) => milli / 1000 + 0;

// ── the ledger ───────────────────────────────────────────────────────────

/** Draws `milli` from the oldest unexpired top-ups first. Whatever no top-up covers is simply a negative balance. */
async function consume(tx: Tx, milli: number, ledger: LedgerKey = PROVIDER, now = new Date()): Promise<void> {
  let left = milli;
  if (left <= 0) return;
  const topups = await tx.$queryRaw<Array<{ id: string; milliCredits: number; consumedMilli: number }>>`
    SELECT "id", "milliCredits", "consumedMilli" FROM "ProviderCreditLedger"
    WHERE "provider" = ${ledger} AND "kind" = 'TOPUP' AND "expiredAt" IS NULL
      AND "consumedMilli" < "milliCredits" AND ("expiresAt" IS NULL OR "expiresAt" > ${now})
    ORDER BY "expiresAt" ASC NULLS LAST, "createdAt" ASC
    FOR UPDATE`;
  for (const t of topups) {
    if (left <= 0) break;
    const take = Math.min(left, t.milliCredits - t.consumedMilli);
    await tx.providerCreditLedger.update({ where: { id: t.id }, data: { consumedMilli: { increment: take } } });
    left -= take;
  }
}

/**
 * Ledger credits per dollar: what the latest top-up recorded with a price cost (credits ÷ dollars),
 * or Higgsfield's former rate of about 16 a dollar. Turns a dollar-only estimate into credits.
 */
export async function creditsPerUsd(): Promise<number> {
  const last = await db.providerCreditLedger.findFirst({
    where: { provider: PROVIDER, kind: "TOPUP", usdMicros: { gt: 0 } },
    orderBy: { createdAt: "desc" },
    select: { milliCredits: true, usdMicros: true },
  });
  if (!last?.usdMicros) return 16;
  const rate = last.milliCredits / 1000 / (last.usdMicros / 1_000_000);
  return Number.isFinite(rate) && rate > 0 ? rate : 16;
}

export interface ProviderBalance {
  ledger: LedgerKey;
  /** Thousandths of a credit; negative when usage ran past the recorded top-ups */
  milliCredits: number;
  credits: number;
  /** Unused credits that lapse in the next 30 days */
  expiringSoonCredits: number;
  nextExpiry: string | null;
  lastTopUpAt: string | null;
  usedThisMonthCredits: number;
  hasTopUps: boolean;
}

/** A ledger's balance (Higgsfield credits, or BytePlus US dollars, in `credits`), this month's use and what lapses soon. */
export async function providerBalance(ledger: LedgerKey = PROVIDER, now = new Date()): Promise<ProviderBalance> {
  const [sum, month, soon, last] = await Promise.all([
    db.providerCreditLedger.aggregate({ where: { provider: ledger }, _sum: { milliCredits: true } }),
    db.providerCreditLedger.aggregate({ where: { provider: ledger, kind: "USAGE", createdAt: { gte: monthStartEAT(now) } }, _sum: { milliCredits: true } }),
    db.providerCreditLedger.findMany({
      where: { provider: ledger, kind: "TOPUP", expiredAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + 30 * DAY) } },
      select: { milliCredits: true, consumedMilli: true, expiresAt: true },
      orderBy: { expiresAt: "asc" },
    }),
    db.providerCreditLedger.findFirst({ where: { provider: ledger, kind: "TOPUP" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  const milli = sum._sum.milliCredits ?? 0;
  return {
    ledger,
    milliCredits: milli,
    credits: fromMilli(milli),
    expiringSoonCredits: fromMilli(soon.reduce((n, t) => n + (t.milliCredits - t.consumedMilli), 0)),
    nextExpiry: soon[0]?.expiresAt?.toISOString() ?? null,
    lastTopUpAt: last?.createdAt.toISOString() ?? null,
    usedThisMonthCredits: fromMilli(-(month._sum.milliCredits ?? 0)),
    hasTopUps: Boolean(last),
  };
}

const topUpSchema = z.object({
  /** Which platform's balance; Higgsfield when not given */
  ledger: z.enum(LEDGER_KEYS).default("HIGGSFIELD"),
  /** Higgsfield credits, or US dollars added to BytePlus */
  credits: z.number().positive().max(10_000_000),
  usd: z.number().min(0).max(1_000_000).nullable().optional(),
  /** When it was bought, if not today (the expiry counts from then) */
  purchasedAt: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  note: z.string().trim().max(200).optional(),
});

/** Records credits bought on console.higgsfield.ai, or money added to the BytePlus account. */
export async function recordTopUp(principal: Principal, raw: unknown, request?: Request) {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins record AI credit top-ups.");
  const input = topUpSchema.parse(raw);
  const bought = input.purchasedAt ? new Date(input.purchasedAt.length === 10 ? `${input.purchasedAt}T12:00:00+03:00` : input.purchasedAt) : new Date();
  if (Number.isNaN(bought.getTime()) || bought.getTime() > Date.now() + DAY) throw new ApiError(422, "VALIDATION_FAILED", "The purchase date is not valid.");
  const spec = LEDGERS[input.ledger];
  // BytePlus is counted in dollars, so what was added is also what it cost.
  const usd = spec.unit === "usd" ? input.credits : input.usd;
  const row = await db.providerCreditLedger.create({
    data: {
      provider: input.ledger,
      kind: "TOPUP",
      milliCredits: toMilli(input.credits),
      usdMicros: usd != null ? Math.round(usd * 1_000_000) : null,
      expiresAt: spec.expires ? new Date(bought.getTime() + TOPUP_LIFETIME_MS) : null,
      note: input.note || null,
      createdById: principal.userId,
      createdAt: bought,
    },
  });
  await audit({ organizationId: null, userId: principal.userId, action: "AI_CREDITS_TOPUP", entity: "ProviderCreditLedger", entityId: row.id, changes: { ledger: input.ledger, credits: input.credits, usd: usd ?? null }, request });
  await rearmLowBalance(input.ledger);
  return providerBalance(input.ledger);
}

const adjustSchema = z.object({
  ledger: z.enum(LEDGER_KEYS).default("HIGGSFIELD"),
  credits: z.number().refine((v) => v !== 0, "Enter a positive or negative number of credits").refine((v) => Math.abs(v) <= 10_000_000, "Too large"),
  note: z.string().trim().min(3, "Say why, e.g. 'matched the Higgsfield console on 3 Oct'").max(200),
});

/** Brings a balance in line with what the platform's own console shows. */
export async function adjustProviderCredits(principal: Principal, raw: unknown, request?: Request) {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins adjust AI credits.");
  const input = adjustSchema.parse(raw);
  const milli = toMilli(input.credits);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.providerCreditLedger.create({
      data: { provider: input.ledger, kind: "ADJUST", milliCredits: milli, usdMicros: LEDGERS[input.ledger].unit === "usd" ? Math.round(input.credits * 1_000_000) : null, note: input.note, createdById: principal.userId },
    });
    if (milli < 0) await consume(tx, -milli, input.ledger);
    return created;
  });
  await audit({ organizationId: null, userId: principal.userId, action: "AI_CREDITS_ADJUST", entity: "ProviderCreditLedger", entityId: row.id, changes: { ledger: input.ledger, credits: input.credits, note: input.note }, request });
  if (milli > 0) await rearmLowBalance(input.ledger);
  return providerBalance(input.ledger);
}

/**
 * What one finished generation cost the platform. One row per asset, so a
 * redelivered worker job records it once.
 */
export async function recordUsage(input: { assetId: string; organizationId: string; modelKey: string | null; milliCredits: number; usdMicros: number | null; note?: string; ledger?: LedgerKey }): Promise<boolean> {
  const ledger = input.ledger ?? PROVIDER;
  if (input.milliCredits <= 0) return false;
  try {
    await db.$transaction(async (tx) => {
      await tx.providerCreditLedger.create({
        data: {
          provider: ledger,
          kind: "USAGE",
          milliCredits: -input.milliCredits,
          usdMicros: input.usdMicros != null ? -input.usdMicros : null,
          organizationId: input.organizationId,
          assetId: input.assetId,
          modelKey: input.modelKey,
          note: input.note ?? null,
        },
      });
      await consume(tx, input.milliCredits, ledger);
    });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

/** Writes off what is left of top-ups past their expiry. Idempotent. */
export async function expireTopUps(now = new Date()): Promise<number> {
  const due = await db.providerCreditLedger.findMany({
    where: { kind: "TOPUP", expiredAt: null, expiresAt: { lte: now } },
    select: { id: true, provider: true },
    take: 100,
  });
  let expired = 0;
  for (const { id, provider } of due) {
    await db.$transaction(async (tx) => {
      const [t] = await tx.$queryRaw<Array<{ milliCredits: number; consumedMilli: number; expiredAt: Date | null }>>`
        SELECT "milliCredits", "consumedMilli", "expiredAt" FROM "ProviderCreditLedger" WHERE "id" = ${id} FOR UPDATE`;
      if (!t || t.expiredAt) return;
      const left = t.milliCredits - t.consumedMilli;
      await tx.providerCreditLedger.update({ where: { id }, data: { expiredAt: now, consumedMilli: t.milliCredits } });
      if (left > 0) {
        await tx.providerCreditLedger.create({
          data: { provider, kind: "EXPIRE", milliCredits: -left, note: "Unused credits from a top-up a year old" },
        });
      }
      expired += 1;
    });
  }
  return expired;
}

// ── budgets and alerts ───────────────────────────────────────────────────

export const budgetSchema = z.object({
  /** Alert when the Higgsfield balance falls below this many credits */
  lowBalanceCredits: z.number().min(0).max(10_000_000).nullable(),
  /** Higgsfield credits the platform plans to use a month */
  monthlyCredits: z.number().min(0).max(100_000_000).nullable(),
  /** Text AI (Claude, NVIDIA) spend a month, US dollars */
  textMonthlyUsd: z.number().min(0).max(1_000_000).nullable(),
  /** Alert when the BytePlus balance falls below this many US dollars */
  bytePlusLowBalanceUsd: z.number().min(0).max(10_000_000).nullable().default(null),
  /** BytePlus spend the platform plans a month, US dollars */
  bytePlusMonthlyUsd: z.number().min(0).max(100_000_000).nullable().default(null),
});
export type AiBudget = z.infer<typeof budgetSchema>;
export const DEFAULT_BUDGET: AiBudget = { lowBalanceCredits: 500, monthlyCredits: null, textMonthlyUsd: null, bytePlusLowBalanceUsd: 20, bytePlusMonthlyUsd: null };
export const THRESHOLDS = [80, 100] as const;

export async function getBudget(): Promise<AiBudget> {
  const row = await db.platformSetting.findUnique({ where: { key: BUDGET_KEY } });
  if (!row?.value) return DEFAULT_BUDGET;
  try {
    return budgetSchema.parse(JSON.parse(row.value));
  } catch {
    return DEFAULT_BUDGET;
  }
}

export async function saveBudget(principal: Principal, raw: unknown, request?: Request): Promise<AiBudget> {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins set AI budgets.");
  const next = budgetSchema.parse(raw);
  const before = await getBudget();
  await db.platformSetting.upsert({
    where: { key: BUDGET_KEY },
    create: { key: BUDGET_KEY, value: JSON.stringify(next), updatedById: principal.userId },
    update: { value: JSON.stringify(next), cipherText: null, iv: null, authTag: null, updatedById: principal.userId },
  });
  await audit({ organizationId: null, userId: principal.userId, action: "AI_BUDGET_UPDATE", entity: "PlatformSetting", entityId: BUDGET_KEY, changes: { before, after: next }, request });
  // A new level re-arms the low-balance alert.
  if (before.lowBalanceCredits !== next.lowBalanceCredits) await db.alertMark.deleteMany({ where: { key: `ai-low:${PROVIDER}` } });
  if (before.bytePlusLowBalanceUsd !== next.bytePlusLowBalanceUsd) await db.alertMark.deleteMany({ where: { key: "ai-low:BYTEPLUS" } });
  return next;
}

/** Claims an alert. True the first time for a key; false while the mark stands. */
export async function claimAlert(key: string): Promise<boolean> {
  const rows = await db.$executeRaw`INSERT INTO "AlertMark" ("key", "createdAt") VALUES (${key}, ${new Date()}) ON CONFLICT ("key") DO NOTHING`;
  return rows === 1;
}

/** A ledger's low-balance level: Higgsfield credits, or BytePlus dollars. */
export function lowLevelFor(budget: AiBudget, ledger: LedgerKey): number | null {
  return ledger === "BYTEPLUS" ? budget.bytePlusLowBalanceUsd : budget.lowBalanceCredits;
}

/** A ledger's monthly budget in its own unit. */
export function monthlyBudgetFor(budget: AiBudget, ledger: LedgerKey): number | null {
  return ledger === "BYTEPLUS" ? budget.bytePlusMonthlyUsd : budget.monthlyCredits;
}

async function rearmLowBalance(ledger: LedgerKey = PROVIDER): Promise<void> {
  const [budget, balance] = await Promise.all([getBudget(), providerBalance(ledger)]);
  const level = lowLevelFor(budget, ledger);
  if (level === null || balance.credits >= level) {
    await db.alertMark.deleteMany({ where: { key: `ai-low:${ledger}` } });
  }
}

/** Percentage of a budget used, or null when there is no budget. */
export function budgetPercent(used: number, budget: number | null): number | null {
  if (budget === null || budget <= 0) return null;
  return Math.round((used / budget) * 1000) / 10;
}

/** The thresholds a percentage has crossed, highest last. */
export function crossed(percent: number | null): number[] {
  if (percent === null) return [];
  return THRESHOLDS.filter((t) => percent >= t);
}

export async function textUsageMicros(since: Date, organizationId?: string, opts: { excludeFeatures?: readonly string[] } = {}): Promise<number> {
  const agg = await db.aiUsage.aggregate({
    where: {
      createdAt: { gte: since },
      ...(organizationId ? { organizationId } : {}),
      ...(opts.excludeFeatures?.length ? { feature: { notIn: [...opts.excludeFeatures] } } : {}),
    },
    _sum: { costMicros: true },
  });
  return agg._sum.costMicros ?? 0;
}

/**
 * The sweep's check: low balance, and this month's spend against each budget.
 * Each alert fires once per condition (a threshold once a month; low balance
 * until a top-up lifts it again). Alerts only: nothing is paused.
 */
export async function checkAiBudgets(now = new Date()): Promise<string[]> {
  const fired: string[] = [];
  const budget = await getBudget();
  const month = monthKeyEAT(now);

  for (const ledger of LEDGER_KEYS) {
    const spec = LEDGERS[ledger];
    const balance = await providerBalance(ledger, now);
    const low = lowLevelFor(budget, ledger);
    const tag = ledger === PROVIDER ? "" : `${ledger.toLowerCase()}-`;
    if (low !== null && balance.hasTopUps) {
      if (balance.credits < low) {
        if (await claimAlert(`ai-low:${ledger}`)) {
          fired.push(`${tag}low`);
          await notify({
            event: "ai.credits_low",
            title: `${spec.label} ${spec.unit === "usd" ? "balance" : "credits"} ${spec.unit === "usd" ? "is" : "are"} low: about ${formatLedger(Math.floor(balance.credits * 100) / 100, ledger)} left`,
            body: `Below your alert level of ${formatLedger(low, ledger)}. Top up on ${spec.console}, then record it under AI & credits. Generation carries on until the provider refuses.`,
            href: `/platform/ai?ledger=${ledger.toLowerCase()}`,
          });
        }
      } else {
        await db.alertMark.deleteMany({ where: { key: `ai-low:${ledger}` } });
      }
    }

    const monthly = monthlyBudgetFor(budget, ledger);
    for (const t of crossed(budgetPercent(balance.usedThisMonthCredits, monthly))) {
      if (await claimAlert(`ai-budget:${ledger}:${month}:${t}`)) {
        fired.push(`${ledger === PROVIDER ? "higgsfield" : ledger.toLowerCase()}-${t}`);
        await notify({
          event: "ai.budget_threshold",
          title: `${spec.label} spend is at ${t}% of this month's budget`,
          body: `${formatLedger(balance.usedThisMonthCredits, ledger)} of ${formatLedger(monthly!, ledger)} used so far in ${month}. Customers keep generating; this is a warning only.`,
          href: `/platform/ai?ledger=${ledger.toLowerCase()}`,
        });
      }
    }
  }

  if (budget.textMonthlyUsd !== null) {
    const usedUsd = (await textUsageMicros(monthStartEAT(now))) / 1_000_000;
    for (const t of crossed(budgetPercent(usedUsd, budget.textMonthlyUsd))) {
      if (await claimAlert(`ai-budget:TEXT:${month}:${t}`)) {
        fired.push(`text-${t}`);
        await notify({
          event: "ai.budget_threshold",
          title: `Text AI spend is at ${t}% of this month's budget`,
          body: `US$${usedUsd.toFixed(2)} of US$${budget.textMonthlyUsd.toFixed(2)} used so far in ${month} on captions, replies and briefs. This is a warning only.`,
          href: "/platform/ai",
        });
      }
    }
  }
  return fired;
}

/** A generation platform refused a generation for lack of funds: tell the admins (once a day per platform). */
export async function alertProviderOutOfCredits(detail: string, ledger: LedgerKey = PROVIDER, now = new Date()): Promise<boolean> {
  const day = new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
  if (!(await claimAlert(`ai-out:${ledger}:${day}`))) return false;
  const spec = LEDGERS[ledger];
  await notify({
    event: "ai.provider_out_of_credits",
    title: `${spec.label} refused a generation: out of ${spec.unit === "usd" ? "funds" : "credits"}`,
    body: `${detail} Customers' credits were refunded. Top up on ${spec.console} and record it under AI & credits.`,
    href: `/platform/ai?ledger=${ledger.toLowerCase()}`,
  });
  return true;
}

let lastCheck = 0;

/** The billing sweep's hook: expiries and budget checks, at most every five minutes. */
export async function aiCreditsSweep(now = new Date()): Promise<{ expired: number; alerts: string[] } | null> {
  if (now.getTime() - lastCheck < 5 * 60_000) return null;
  lastCheck = now.getTime();
  const expired = await expireTopUps(now);
  const alerts = await checkAiBudgets(now);
  return { expired, alerts };
}

// ── BytePlus prices ──────────────────────────────────────────────────────

export const bytePlusPricesSchema = z.object({
  imageUsd: z.number().min(0).max(10),
  videoUsdPerMTok: z.number().min(0).max(1000),
});

/** The rates a BytePlus render is costed at (AI & credits → BytePlus); the defaults until the admin sets them. */
export async function getBytePlusPrices(): Promise<BytePlusPrices & { custom: boolean }> {
  const row = await db.platformSetting.findUnique({ where: { key: BYTEPLUS_PRICES_KEY } });
  if (!row?.value) return { ...DEFAULT_BYTEPLUS_PRICES, custom: false };
  try {
    return { ...bytePlusPricesSchema.parse(JSON.parse(row.value)), custom: true };
  } catch {
    return { ...DEFAULT_BYTEPLUS_PRICES, custom: false };
  }
}

export async function saveBytePlusPrices(principal: Principal, raw: unknown, request?: Request): Promise<BytePlusPrices & { custom: boolean }> {
  if (principal.role !== "SUPER_ADMIN") throw new ApiError(403, "FORBIDDEN", "Only platform admins set BytePlus prices.");
  const next = bytePlusPricesSchema.parse(raw);
  const before = await getBytePlusPrices();
  await db.platformSetting.upsert({
    where: { key: BYTEPLUS_PRICES_KEY },
    create: { key: BYTEPLUS_PRICES_KEY, value: JSON.stringify(next), updatedById: principal.userId },
    update: { value: JSON.stringify(next), cipherText: null, iv: null, authTag: null, updatedById: principal.userId },
  });
  await audit({ organizationId: null, userId: principal.userId, action: "AI_BUDGET_UPDATE", entity: "PlatformSetting", entityId: BYTEPLUS_PRICES_KEY, changes: { before, after: next }, request });
  return { ...next, custom: true };
}
