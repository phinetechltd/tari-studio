/**
 * The platform's two paid generation platforms, each with its own balance ("funds"), top-ups and
 * reports on Platform admin → AI & credits. Pure: the server (src/server/ai-credits.ts,
 * src/server/generation.ts), the admin page and the tests share it.
 *
 *   Higgsfield  counted in Higgsfield credits; a top-up lapses a year after purchase; each render
 *               costs what Higgsfield's estimate endpoint says.
 *   BytePlus    counted in US dollars (the ModelArk account balance); top-ups do not lapse; each
 *               render costs its own usage: Seedream bills per picture, Seedance per output token.
 *
 * Both live in one ledger table (ProviderCreditLedger.provider), so either can be switched on
 * in a click and its history, balance and alerts stay with it.
 */

export type LedgerKey = "HIGGSFIELD" | "BYTEPLUS";
export const LEDGER_KEYS = ["HIGGSFIELD", "BYTEPLUS"] as const satisfies readonly LedgerKey[];

export interface LedgerSpec {
  key: LedgerKey;
  label: string;
  /** What the balance is counted in */
  unit: "credits" | "usd";
  /** Where the admin buys and checks it */
  console: string;
  consoleUrl: string;
  /** Top-ups lapse a year after purchase */
  expires: boolean;
}

export const LEDGERS: Record<LedgerKey, LedgerSpec> = {
  HIGGSFIELD: { key: "HIGGSFIELD", label: "Higgsfield", unit: "credits", console: "console.higgsfield.ai", consoleUrl: "https://console.higgsfield.ai", expires: true },
  BYTEPLUS: { key: "BYTEPLUS", label: "BytePlus", unit: "usd", console: "the BytePlus console", consoleUrl: "https://console.byteplus.com/ark", expires: false },
};

export function isLedgerKey(v: unknown): v is LedgerKey {
  return typeof v === "string" && (LEDGER_KEYS as readonly string[]).includes(v);
}

/** The ledger for a generation platform's name ("byteplus" → BYTEPLUS); the simulator books to Higgsfield, as before. */
export function ledgerFor(provider: string | null | undefined): LedgerKey {
  return provider?.toLowerCase() === "byteplus" ? "BYTEPLUS" : "HIGGSFIELD";
}

/** An amount in a ledger's own unit, for people: "1,250.5 credits" or "US$12.40". */
export function formatLedger(amount: number, key: LedgerKey): string {
  if (LEDGERS[key].unit === "usd") {
    const sign = amount < 0 ? "-" : "";
    return `${sign}US$${Math.abs(amount).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `${amount.toLocaleString("en-KE", { maximumFractionDigits: 1 })} credits`;
}

// ── BytePlus prices ─────────────────────────────────────────────────────

export interface BytePlusPrices {
  /** US$ per picture (Seedream) */
  imageUsd: number;
  /** US$ per million output tokens (Seedance video) */
  videoUsdPerMTok: number;
}

/** Starting points only: the admin sets the rates on their BytePlus price list (AI & credits → BytePlus). */
export const DEFAULT_BYTEPLUS_PRICES: BytePlusPrices = { imageUsd: 0.03, videoUsdPerMTok: 2.5 };

const SIDES: Record<string, [number, number]> = { "480p": [854, 480], "720p": [1280, 720], "1080p": [1920, 1080] };

/**
 * Seedance's output tokens for a clip when the task did not report them: width × height × frames
 * per second × seconds ÷ 1024 (BytePlus's own formula), at 24 frames a second.
 */
export function estimateVideoTokens(resolution: string | null | undefined, seconds: number | null | undefined, fps = 24): number {
  const [w, h] = SIDES[(resolution ?? "720p").toLowerCase()] ?? SIDES["720p"]!;
  return Math.round((w * h * fps * Math.max(1, seconds ?? 5)) / 1024);
}

export interface BytePlusUsage {
  /** Seedance: the task's usage.completion_tokens */
  completionTokens?: number | null;
  /** Seedream: usage.generated_images */
  generatedImages?: number | null;
}

/** Reads ModelArk's usage block (image reply or video task). */
export function readBytePlusUsage(raw: unknown): BytePlusUsage {
  const u = (raw as { usage?: { completion_tokens?: unknown; generated_images?: unknown; total_tokens?: unknown } } | null)?.usage;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  return { completionTokens: n(u?.completion_tokens) ?? n(u?.total_tokens), generatedImages: n(u?.generated_images) };
}

/**
 * What one finished BytePlus render cost, in US$ micro-units, and how it was worked out. A picture
 * costs the per-picture rate; a video its output tokens at the per-million rate (estimated from
 * the clip's size and length when the task reported none).
 */
export function bytePlusCost(
  media: "IMAGE" | "VIDEO",
  usage: BytePlusUsage,
  prices: BytePlusPrices,
  clip: { resolution?: string | null; seconds?: number | null } = {},
): { usdMicros: number; tokens: number | null; estimated: boolean } {
  if (media === "IMAGE") {
    const images = usage.generatedImages && usage.generatedImages > 0 ? usage.generatedImages : 1;
    return { usdMicros: Math.round(images * prices.imageUsd * 1_000_000), tokens: null, estimated: false };
  }
  const reported = usage.completionTokens && usage.completionTokens > 0 ? usage.completionTokens : null;
  const tokens = reported ?? estimateVideoTokens(clip.resolution, clip.seconds);
  return { usdMicros: Math.round((tokens / 1_000_000) * prices.videoUsdPerMTok * 1_000_000), tokens, estimated: reported === null };
}

/** A US$ micro amount as a BytePlus ledger amount (thousandths of a dollar). */
export const usdMicrosToLedgerMilli = (usdMicros: number) => Math.round(usdMicros / 1000);
