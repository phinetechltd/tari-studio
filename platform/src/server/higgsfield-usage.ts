import "server-only";

import { env } from "@/lib/env";

/**
 * What Higgsfield itself counts for this account (GET /models/usage, docs.higgsfield.ai,
 * "Usage and billing"): completed generations and their cost in USD, by model. Higgsfield has
 * no balance endpoint, so this is the check on the platform's own ledger. It is analytics, not
 * a billing record: it can lag, so it is shown beside the ledger, never written into it.
 */

export interface ProviderUsage {
  usd: number;
  generations: number;
  byModel: Array<{ model: string; generations: number; usd: number }>;
}

interface UsageRow {
  model?: string;
  quantity?: string | number;
  cost?: string | number;
}

/** Sums the buckets of one or more /models/usage pages. Exported for tests. */
export function sumUsage(pages: Array<{ time_series?: Array<{ results?: UsageRow[] }> } | null>): ProviderUsage {
  const byModel = new Map<string, { generations: number; usd: number }>();
  for (const page of pages) {
    for (const bucket of page?.time_series ?? []) {
      for (const r of bucket.results ?? []) {
        const model = r.model || "unknown";
        const row = byModel.get(model) ?? { generations: 0, usd: 0 };
        row.generations += Number(r.quantity) || 0;
        row.usd += Number(r.cost) || 0;
        byModel.set(model, row);
      }
    }
  }
  const list = [...byModel.entries()].map(([model, v]) => ({ model, generations: v.generations, usd: Math.round(v.usd * 10_000) / 10_000 })).sort((a, b) => b.usd - a.usd);
  return {
    usd: Math.round(list.reduce((n, r) => n + r.usd, 0) * 10_000) / 10_000,
    generations: list.reduce((n, r) => n + r.generations, 0),
    byModel: list,
  };
}

/**
 * Higgsfield's count of completed generations and their dollar cost between `start` and `end`
 * (at most 31 days). Null when the credentials are missing or the call fails; never throws.
 */
export async function higgsfieldUsage(start: Date, end = new Date()): Promise<{ usage: ProviderUsage | null; error: string | null }> {
  const credentials = env().HF_CREDENTIALS;
  if (!credentials?.includes(":")) return { usage: null, error: "Higgsfield credentials are not set." };
  const from = new Date(Math.max(start.getTime(), end.getTime() - 31 * 86_400_000));
  const pages: Array<{ time_series?: Array<{ results?: UsageRow[] }>; total?: number; page?: number; limit?: number }> = [];
  try {
    for (let page = 1; page <= 5; page++) {
      const url = new URL("https://api.higgsfield.ai/models/usage");
      url.searchParams.set("start", from.toISOString());
      url.searchParams.set("end", end.toISOString());
      url.searchParams.set("timeframe", "day");
      url.searchParams.set("bound_to_timeframe", "false");
      url.searchParams.set("page", String(page));
      url.searchParams.set("limit", "100");
      const res = await fetch(url, { headers: { Authorization: `Key ${credentials}`, Accept: "application/json" }, signal: AbortSignal.timeout(8_000), cache: "no-store" });
      if (!res.ok) return { usage: null, error: `Higgsfield answered ${res.status} for its usage report.` };
      const body = (await res.json().catch(() => null)) as (typeof pages)[number] | null;
      pages.push(body ?? {});
      const seen = (body?.page ?? page) * (body?.limit ?? 100);
      if (!body?.time_series?.length || !body.total || seen >= body.total) break;
    }
  } catch (e) {
    return { usage: null, error: `Higgsfield's usage report could not be read (${(e as Error).message}).` };
  }
  return { usage: sumUsage(pages), error: null };
}
