import "server-only";

import crypto from "node:crypto";

import { env } from "@/lib/env";
import { MODES, normaliseStatus, outputUrl, type GenerationMode, type RemoteStatus } from "@/lib/generation-models";
import { configuredProviderName, providerName } from "@/lib/providers";
import { modeRefusal } from "@/lib/build-on";

import { usdFromDescription, type PricedRequest } from "@/lib/higgsfield-pricing";

import { creditsPerUsd } from "./ai-credits";
import { byteplus, isBytePlusRequest } from "./byteplus";

/**
 * Talks to the Higgsfield API (docs.higgsfield.ai): submit a request, then poll
 * `/requests/{id}/status` until it completes. Plain fetch against the documented
 * REST API rather than `@higgsfield/client`, whose v2 client can only submit or
 * block until done; the worker needs a separate status call it can schedule.
 *
 * A simulator stands in during development and tests (GENERATION_PROVIDER=
 * simulator): it "finishes" after a few seconds with the bundled sample media,
 * and a prompt containing "[fail]" fails, so refunds can be exercised.
 */

export class GenerationProviderError extends Error {
  constructor(
    message: string,
    /** False when retrying cannot help (bad key, no credits, rejected input) */
    readonly retryable: boolean,
    /** The provider account has no credits left (HTTP 403) */
    readonly outOfCredits = false,
  ) {
    super(message);
    this.name = "GenerationProviderError";
  }
}

export interface RemoteState {
  status: RemoteStatus;
  url: string | null;
  raw: unknown;
}

/** What the provider says a request will cost, before it is sent. */
export interface CostEstimate {
  /** Thousandths of a provider credit */
  milliCredits: number;
  /** USD micro-units, when given */
  usdMicros: number | null;
}

export interface GenerationProvider {
  readonly name: "higgsfield" | "byteplus" | "simulator";
  /** Whose credits pay: the platform's account, or an organisation's own saved key */
  readonly billedTo: "platform" | "organization";
  submit(endpoint: string, input: Record<string, unknown>, mode: GenerationMode): Promise<string>;
  status(requestId: string): Promise<RemoteState>;
  /** The cost of a request, from POST /estimate/{endpoint} (same body as the request). Null when unavailable. */
  estimate(endpoint: string, input: Record<string, unknown>, mode: GenerationMode): Promise<CostEstimate | null>;
  /**
   * Hands the provider a picture and returns the public URL to pass as `image_url`
   * (docs.higgsfield.ai, "File uploads": generate-upload-url, then PUT to the presigned URL).
   */
  uploadImage(bytes: Uint8Array, mimeType: string): Promise<string>;
}

/**
 * Higgsfield's estimate → integers. It used to give credits and dollars ({"credits": "1.500",
 * "usd": "0.094"}); it now bills a dollar balance and answers with dollars only ({"usd": "0.094"}).
 * Dollars are then turned into ledger credits at `creditsPerUsd`, so the balance keeps going down.
 * Some models (Wan 3.0) answer with a price list in words ({"type": "description", "pricing_description":
 * "... USD per video second: 480p: $0.0375; 720p: $0.0750 ..."}): the request's resolution and length
 * price it (src/lib/higgsfield-pricing.ts). Null for anything unreadable.
 */
export function parseEstimate(body: unknown, creditsPerUsd: number = DEFAULT_CREDITS_PER_USD, request: PricedRequest = {}): CostEstimate | null {
  const b = body as { credits?: unknown; usd?: unknown; type?: unknown; pricing_description?: unknown } | null;
  if (!b || typeof b !== "object") return null;
  if (b.usd === undefined && b.credits === undefined && typeof b.pricing_description === "string") {
    const usd = usdFromDescription(b.pricing_description, request);
    if (usd === null || !(creditsPerUsd > 0)) return null;
    const usdMicros = Math.round(usd * 1_000_000);
    return { milliCredits: Math.round(usd * creditsPerUsd * 1000), usdMicros };
  }
  const usdRaw = b.usd === undefined || b.usd === null || b.usd === "" ? NaN : Number(b.usd);
  const usdMicros = Number.isFinite(usdRaw) && usdRaw >= 0 ? Math.round(usdRaw * 1_000_000) : null;
  const creditsRaw = b.credits === undefined || b.credits === null || b.credits === "" ? NaN : Number(b.credits);
  if (Number.isFinite(creditsRaw) && creditsRaw >= 0) return { milliCredits: Math.round(creditsRaw * 1000), usdMicros };
  if (usdMicros === null || !(creditsPerUsd > 0)) return null;
  return { milliCredits: Math.round((usdMicros / 1_000_000) * creditsPerUsd * 1000), usdMicros };
}

/** Higgsfield's own rate when credits were still quoted: 1.5 credits for $0.094, about 16 credits a dollar. */
export const DEFAULT_CREDITS_PER_USD = 16;

const BASE = "https://api.higgsfield.ai";

function describeHttpError(status: number, body: unknown): GenerationProviderError {
  const detail =
    typeof (body as { detail?: unknown })?.detail === "string"
      ? (body as { detail: string }).detail
      : JSON.stringify((body as { detail?: unknown })?.detail ?? body ?? "").slice(0, 300);
  if (status === 401) return new GenerationProviderError("The generation service rejected our API key.", false);
  // Higgsfield answers 403 both for an empty balance and for an endpoint the key may not use; the detail says which.
  if (status === 403) return new GenerationProviderError(`The generation account is out of credits, or this key may not use the endpoint (403: ${detail}).`, false, true);
  if (status === 400 || status === 422) {
    return new GenerationProviderError(`The generation service rejected the request: ${detail}`, false);
  }
  if (status === 429) return new GenerationProviderError("The generation service is busy. Retrying.", true);
  return new GenerationProviderError(`The generation service returned ${status}.`, status >= 500);
}

function higgsfield(credentials: string, billedTo: GenerationProvider["billedTo"] = "platform"): GenerationProvider {
  const headers = { Authorization: `Key ${credentials}`, "Content-Type": "application/json", Accept: "application/json" };

  return {
    name: "higgsfield",
    billedTo,

    async estimate(endpoint, input) {
      try {
        const res = await fetch(`${BASE}/estimate/${endpoint}`, {
          method: "POST",
          headers,
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(15_000),
        });
        const body = await res.json().catch(() => null);
        const parsed = res.ok ? parseEstimate(body, await creditsPerUsd(), { resolution: input.resolution, duration: input.duration }) : null;
        // A missing estimate means the render is never deducted from the balance: say so in the logs.
        if (!parsed) console.warn(`[higgsfield] no usable estimate for ${endpoint} (HTTP ${res.status}): ${JSON.stringify(body).slice(0, 200)}`);
        return parsed;
      } catch (e) {
        console.warn(`[higgsfield] estimate failed for ${endpoint}: ${(e as Error).message}`);
        return null; // an estimate is bookkeeping; never a reason to fail the render
      }
    },

    async uploadImage(bytes, mimeType) {
      let res: Response;
      try {
        res = await fetch(`${BASE}/files/generate-upload-url`, {
          method: "POST",
          headers,
          body: JSON.stringify({ content_type: mimeType }),
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        throw new GenerationProviderError(`Could not reach the generation service (${(e as Error).message}).`, true);
      }
      // The docs name the PUT's required headers `upload_headers` (Content-Type, x-amz-tagging, …).
      const body = (await res.json().catch(() => null)) as { upload_url?: string; public_url?: string; upload_headers?: Record<string, string>; headers?: Record<string, string> } | null;
      if (!res.ok) throw describeHttpError(res.status, body);
      if (!body?.upload_url || !body.public_url) throw new GenerationProviderError("The generation service did not return an upload link.", true);
      try {
        // The presigned link is not ours to sign: never send the API key to it.
        const put = await fetch(body.upload_url, {
          method: "PUT",
          headers: { "Content-Type": mimeType, ...(body.upload_headers ?? body.headers ?? {}) },
          body: new Uint8Array(bytes),
          signal: AbortSignal.timeout(60_000),
        });
        if (!put.ok) throw new GenerationProviderError(`Sending the picture failed (HTTP ${put.status}).`, put.status >= 500);
      } catch (e) {
        if (e instanceof GenerationProviderError) throw e;
        throw new GenerationProviderError(`Could not send the picture (${(e as Error).message}).`, true);
      }
      return body.public_url;
    },

    async submit(endpoint, input) {
      let res: Response;
      try {
        res = await fetch(`${BASE}/${endpoint}`, {
          method: "POST",
          headers,
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(60_000),
        });
      } catch (e) {
        throw new GenerationProviderError(`Could not reach the generation service (${(e as Error).message}).`, true);
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) throw describeHttpError(res.status, body);
      const requestId = (body as { request_id?: string; id?: string } | null)?.request_id ?? (body as { id?: string })?.id;
      if (!requestId) throw new GenerationProviderError("The generation service did not return a request id.", true);
      return requestId;
    },

    async status(requestId) {
      let res: Response;
      try {
        res = await fetch(`${BASE}/requests/${encodeURIComponent(requestId)}/status`, {
          headers,
          signal: AbortSignal.timeout(30_000),
        });
      } catch (e) {
        throw new GenerationProviderError(`Could not reach the generation service (${(e as Error).message}).`, true);
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) throw describeHttpError(res.status, body);
      return { status: normaliseStatus((body as { status?: unknown } | null)?.status), url: outputUrl(body), raw: body };
    },
  };
}

/** Bundled sample media the simulator "generates" (copied into public/showcase). */
const SAMPLES = {
  IMAGE: "sim://showcase/tari-poster.jpg",
  VIDEO: "sim://showcase/tari-spot-5s.mp4",
};

function simulator(delayMs = Number(process.env.SIMULATOR_GEN_MS ?? 8000)): GenerationProvider {
  return {
    name: "simulator",
    billedTo: "platform",
    // Plausible, fixed figures so the admin's AI page has numbers in development.
    async estimate(_endpoint, input, mode) {
      if (MODES[mode].media === "IMAGE") return { milliCredits: 1500, usdMicros: 94_000 };
      const seconds = Number(input.duration) || 5;
      return { milliCredits: seconds * 1250, usdMicros: seconds * 78_000 };
    },
    async uploadImage(bytes) {
      // A stand-in link: the simulator never reads it.
      return `sim://upload/${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16)}`;
    },
    async submit(_endpoint, input, mode) {
      const fails = typeof input.prompt === "string" && input.prompt.includes("[fail]");
      const media = MODES[mode].media;
      return `sim_${media}_${fails ? "F" : "S"}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    },
    async status(requestId) {
      const [, media, outcome, at] = requestId.split("_");
      if (Date.now() - Number(at) < delayMs) return { status: "in_progress", url: null, raw: null };
      if (outcome === "F") return { status: "failed", url: null, raw: { status: "failed", detail: "Simulated failure" } };
      const url = media === "IMAGE" ? SAMPLES.IMAGE : SAMPLES.VIDEO;
      return { status: "completed", url, raw: { status: "completed" } };
    },
  };
}

function higgsfieldFromEnv(): GenerationProvider {
  const credentials = env().HF_CREDENTIALS;
  if (!credentials || !credentials.includes(":")) {
    throw new GenerationProviderError("Generation is not configured: the platform admin sets HF_CREDENTIALS (Settings → Deployment keys, or the server .env).", false);
  }
  return higgsfield(credentials, "platform");
}

function bytePlusFromEnv(): GenerationProvider {
  const e = env();
  if (!e.BYTEPLUS_API_KEY) {
    throw new GenerationProviderError("Generation is not configured: the platform admin sets BYTEPLUS_API_KEY (Settings → Deployment keys, or the server .env).", false);
  }
  return byteplus({
    apiKey: e.BYTEPLUS_API_KEY,
    baseUrl: e.BYTEPLUS_BASE_URL,
    imageModel: e.BYTEPLUS_IMAGE_MODEL,
    videoModel: e.BYTEPLUS_VIDEO_MODEL,
    videoAudio: e.BYTEPLUS_VIDEO_AUDIO === "on",
  });
}

/**
 * The provider for new generations: the platform the super admin chose in Settings
 * (GENERATION_PROVIDER = higgsfield | byteplus). Refuses the simulator in production.
 */
export function generationProvider(): GenerationProvider {
  const name = providerName("GENERATION");
  if (name === "simulator") return simulator();
  if (name === "byteplus") return bytePlusFromEnv();
  return higgsfieldFromEnv();
}

/** The paid platforms, by their setting name. */
export type LivePlatform = "higgsfield" | "byteplus";

/** Whether a platform has its key saved (it may still refuse a request for other reasons). */
export function platformConfigured(name: LivePlatform): boolean {
  const e = env();
  return name === "byteplus" ? Boolean(e.BYTEPLUS_API_KEY?.trim()) : Boolean(e.HF_CREDENTIALS?.includes(":"));
}

/**
 * The platforms a new generation may use, in order: the chosen one, then (with GENERATION_FALLBACK
 * on) the other one when it has its key. A chosen platform without its key is skipped when the
 * other can stand in. The simulator never falls back.
 */
export function generationPlatforms(): LivePlatform[] | ["simulator"] {
  const chosen = providerName("GENERATION");
  if (chosen === "simulator") return ["simulator"];
  const first = chosen as LivePlatform;
  const other: LivePlatform = first === "byteplus" ? "higgsfield" : "byteplus";
  if (env().GENERATION_FALLBACK === "off" || !platformConfigured(other)) return [first];
  return platformConfigured(first) ? [first, other] : [other];
}

/** The provider client for one platform. */
export function providerFor(name: LivePlatform | "simulator"): GenerationProvider {
  if (name === "simulator") return simulator();
  return name === "byteplus" ? bytePlusFromEnv() : higgsfieldFromEnv();
}

/**
 * The provider for an organisation's generations: generation is platform-managed,
 * so every organisation runs on the deployment's chosen platform and keys. The
 * organizationId stays in the signature for the callers and for metering.
 */
export async function generationProviderFor(organizationId: string): Promise<GenerationProvider> {
  void organizationId;
  return generationProvider();
}

/**
 * The provider an existing request belongs to, judged by its id, so a render keeps
 * being checked where it started even after the admin switches platforms.
 */
export async function providerForRequest(requestId: string, organizationId?: string): Promise<GenerationProvider> {
  void organizationId;
  if (requestId.startsWith("sim_")) return simulator();
  if (isBytePlusRequest(requestId)) return bytePlusFromEnv();
  return higgsfieldFromEnv();
}

/**
 * Why the generation service in use cannot make this kind of generation, in plain words; null when it
 * can. Checked before a quote is made and before anything is charged, so a refused mode never costs
 * credits or fails later in the worker.
 */
export function modeUnavailable(mode: GenerationMode): string | null {
  // With a fallback, a kind of generation is unavailable only when every platform in the chain refuses it.
  let platforms: string[];
  try {
    platforms = generationPlatforms();
  } catch {
    platforms = [configuredProviderName("GENERATION")];
  }
  const refusals = platforms.map((p) => modeRefusal(p, mode, { videoModel: env().BYTEPLUS_VIDEO_MODEL }));
  return refusals.every((r) => r !== null) ? refusals[0]! : null;
}

/** The kinds of generation the service in use does not make (the Studio shows them as unavailable). */
export function unavailableModes(): GenerationMode[] {
  return (Object.keys(MODES) as GenerationMode[]).filter((m) => modeUnavailable(m) !== null);
}
