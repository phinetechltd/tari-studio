/**
 * Higgsfield's estimate endpoint answers some models (Wan 3.0, behind AK1 and AK2) with a price list in
 * words instead of an amount:
 *
 *   {"type": "description", "pricing_description": "Standard self-serve rates in USD per video second:
 *    480p: $0.0375; 720p: $0.0750; 1080p: $0.1500. Total price = selected rate × output duration in seconds."}
 *
 * This reads that list and prices the request from its resolution and length, so a finished video is
 * still taken off the balance. Pure: src/server/higgsfield.ts and the tests use it.
 */

export interface PricedRequest {
  /** "720p", from the request body */
  resolution?: unknown;
  /** Seconds, from the request body */
  duration?: unknown;
}

/** The USD rate for each resolution in the list ("720p" → 0.075), lower-cased keys. */
export function ratesFromDescription(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of text.matchAll(/(\d{3,4}p)\s*[:=]\s*(?:US)?\$\s*(\d+(?:\.\d+)?)/gi)) {
    out[m[1]!.toLowerCase()] = Number(m[2]);
  }
  return out;
}

/** A single flat rate ("$0.03 per image", "USD 0.05 per second"), when the list has no resolutions. */
function flatRate(text: string): number | null {
  const m = /(?:US)?\$\s*(\d+(?:\.\d+)?)|USD\s*(\d+(?:\.\d+)?)/i.exec(text);
  const v = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/**
 * What the request costs in US dollars from a price-list answer, or null when it cannot be read.
 * Per-second lists are multiplied by the duration; a resolution not on the list takes the nearest one
 * at or above it (or the highest), so the balance is never under-charged.
 */
export function usdFromDescription(description: string, request: PricedRequest): number | null {
  const text = description.replace(/\s+/g, " ");
  const perSecond = /per\s+(?:video\s+)?second|\/\s*s(?:ec(?:ond)?)?\b|× output duration/i.test(text);
  const rates = ratesFromDescription(text);
  let rate: number | null = null;
  const keys = Object.keys(rates);
  if (keys.length) {
    const want = typeof request.resolution === "string" ? request.resolution.toLowerCase() : "";
    if (rates[want] !== undefined) rate = rates[want]!;
    else {
      const height = (k: string) => Number(k.replace(/p$/, ""));
      const target = height(want) || 720;
      const sorted = keys.sort((a, b) => height(a) - height(b));
      const pick = sorted.find((k) => height(k) >= target) ?? sorted[sorted.length - 1]!;
      rate = rates[pick]!;
    }
  } else {
    rate = flatRate(text);
  }
  if (rate === null) return null;
  if (!perSecond) return rate;
  const seconds = Number(request.duration);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return rate * seconds;
}
