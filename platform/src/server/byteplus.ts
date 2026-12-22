import "server-only";

import { MODES, normaliseStatus, type GenerationMode } from "@/lib/generation-models";

import { GenerationProviderError, type GenerationProvider, type RemoteState } from "./higgsfield";

/**
 * BytePlus ModelArk (ByteDance's Seedream images and Seedance video), as a drop-in for
 * Higgsfield. The platform admin picks one in Settings → Deployment keys
 * (GENERATION_PROVIDER = higgsfield | byteplus).
 *
 * The rest of the pipeline builds Higgsfield-shaped bodies (buildModelInput); this adapter
 * reads the fields it needs from them (prompt, aspect_ratio, duration, image_url,
 * end_image_url, image_urls) and sends ModelArk's own request:
 *
 *   images  POST {base}/images/generations                 synchronous: the reply carries the picture URL
 *   video   POST {base}/contents/generations/tasks          returns a task id
 *           GET  {base}/contents/generations/tasks/{id}     queued | running | succeeded | failed | cancelled | expired
 *
 * Auth is `Authorization: Bearer <ARK API key>` (ModelArk console → API keys). Pictures are
 * sent inline as data URLs, so there is no upload step. Request ids are prefixed so a
 * request is always checked on the service that started it, even after the admin switches.
 */

/** Ids of requests started on BytePlus: a finished picture carries its URL, a video its task id. */
export const BYTEPLUS_IMAGE_PREFIX = "bpimg:";
export const BYTEPLUS_VIDEO_PREFIX = "bpvid:";

export function isBytePlusRequest(requestId: string): boolean {
  return requestId.startsWith(BYTEPLUS_IMAGE_PREFIX) || requestId.startsWith(BYTEPLUS_VIDEO_PREFIX);
}

export interface BytePlusConfig {
  apiKey: string;
  baseUrl: string;
  imageModel: string;
  videoModel: string;
  /** Ask the video model for a soundtrack (Seedance 1.5 and later) */
  videoAudio: boolean;
}

/** Pixel sizes Seedream accepts for each shape (about 4 megapixels, the "2K" tier). */
const IMAGE_SIZES: Record<string, string> = {
  "1:1": "2048x2048",
  "9:16": "1440x2560",
  "16:9": "2560x1440",
  "3:4": "1728x2304",
  "4:3": "2304x1728",
};

function describeHttpError(status: number, body: unknown): GenerationProviderError {
  const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
  const detail = `${err?.code ?? ""}${err?.code && err?.message ? ": " : ""}${err?.message ?? ""}`.slice(0, 300) || JSON.stringify(body ?? "").slice(0, 300);
  if (status === 401) return new GenerationProviderError("BytePlus rejected our API key.", false);
  if (status === 403) {
    // ModelArk answers 403 for an unpaid balance and for a model that is not activated on the account.
    const outOfCredits = /balance|arrear|overdue|quota|insufficient/i.test(detail);
    return new GenerationProviderError(`BytePlus refused the request (403: ${detail}). Check the balance and that the model is activated in ModelArk.`, false, outOfCredits);
  }
  if (status === 400 || status === 404 || status === 422) {
    if (/Sensitive/i.test(detail)) return new GenerationProviderError(`The content filter blocked the request (${detail}).`, false);
    return new GenerationProviderError(`BytePlus rejected the request: ${detail}`, false);
  }
  if (status === 429) return new GenerationProviderError("BytePlus is busy. Retrying.", true);
  return new GenerationProviderError(`BytePlus returned ${status}.`, status >= 500);
}

async function call(cfg: BytePlusConfig, path: string, init: { method: "GET" | "POST"; body?: unknown; timeoutMs: number }): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl.replace(/\/+$/, "")}/${path}`, {
      method: init.method,
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(init.timeoutMs),
    });
  } catch (e) {
    throw new GenerationProviderError(`Could not reach BytePlus (${(e as Error).message}).`, true);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw describeHttpError(res.status, body);
  return body;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v : undefined);

/** The ModelArk image request for a Higgsfield-shaped body. Exported for tests. */
export function bytePlusImageBody(cfg: Pick<BytePlusConfig, "imageModel">, input: Record<string, unknown>): Record<string, unknown> {
  const refs = [...(Array.isArray(input.image_urls) ? input.image_urls : []), str(input.image_url)].filter((u): u is string => typeof u === "string" && Boolean(u));
  return {
    model: cfg.imageModel,
    prompt: String(input.prompt ?? ""),
    size: IMAGE_SIZES[String(input.aspect_ratio)] ?? "2048x2048",
    response_format: "url",
    watermark: false,
    sequential_image_generation: "disabled",
    ...(refs.length === 1 ? { image: refs[0] } : refs.length > 1 ? { image: refs } : {}),
  };
}

/** The ModelArk video task for a Higgsfield-shaped body. Exported for tests. */
export function bytePlusVideoBody(cfg: Pick<BytePlusConfig, "videoModel" | "videoAudio">, input: Record<string, unknown>, mode: GenerationMode): Record<string, unknown> {
  if (mode === "edit" || mode === "extend") {
    throw new GenerationProviderError(`"${MODES[mode].label}" is not available on BytePlus. Switch generation to Higgsfield for it.`, false);
  }
  if ((Array.isArray(input.video_urls) && input.video_urls.length) || (Array.isArray(input.audio_urls) && input.audio_urls.length)) {
    throw new GenerationProviderError("Clips and audio as references are not available on BytePlus yet. Attach pictures only, or switch generation to Higgsfield.", false);
  }
  // Seedance takes its settings as commands after the prompt; a first frame decides the shape itself.
  const first = str(input.image_url);
  const commands = [
    `--resolution ${str(input.resolution) ?? "720p"}`,
    ...(first ? [] : [`--ratio ${str(input.aspect_ratio) ?? "16:9"}`]),
    ...(typeof input.duration === "number" ? [`--duration ${input.duration}`] : []),
    "--watermark false",
  ];
  const content: Array<Record<string, unknown>> = [{ type: "text", text: `${String(input.prompt ?? "").trim()} ${commands.join(" ")}` }];
  if (first) content.push({ type: "image_url", image_url: { url: first }, role: "first_frame" });
  const last = str(input.end_image_url);
  if (last) content.push({ type: "image_url", image_url: { url: last }, role: "last_frame" });
  for (const url of Array.isArray(input.image_urls) ? input.image_urls : []) {
    if (typeof url === "string" && url) content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
  }
  return { model: cfg.videoModel, content, ...(cfg.videoAudio ? { generate_audio: true } : {}) };
}

/** A task's status, in the words the rest of the pipeline uses. Exported for tests. */
export function bytePlusTaskState(body: unknown): RemoteState {
  const b = body as { status?: string; content?: { video_url?: string }; error?: { code?: string; message?: string } } | null;
  const raw = String(b?.status ?? "").toLowerCase();
  const status = raw === "expired" ? "failed" : raw === "queued" ? "queued" : normaliseStatus(raw);
  const detail = b?.error ? `${b.error.code ?? ""} ${b.error.message ?? ""}`.trim() : undefined;
  const blocked = /Sensitive/i.test(detail ?? "");
  return {
    status: blocked && status === "failed" ? "nsfw" : status,
    url: b?.content?.video_url ?? null,
    raw: { ...(b ?? {}), ...(detail ? { detail } : {}) },
  };
}

export function byteplus(cfg: BytePlusConfig): GenerationProvider {
  return {
    name: "byteplus",
    billedTo: "platform",

    // ModelArk has no estimate endpoint; spend is read from the BytePlus billing console.
    async estimate() {
      return null;
    },

    async uploadImage(bytes, mimeType) {
      return `data:${mimeType};base64,${Buffer.from(bytes).toString("base64")}`;
    },

    async submit(_endpoint, input, mode) {
      if (MODES[mode].media === "IMAGE") {
        const body = (await call(cfg, "images/generations", { method: "POST", body: bytePlusImageBody(cfg, input), timeoutMs: 180_000 })) as { data?: Array<{ url?: string }> } | null;
        const url = body?.data?.find((d) => d.url)?.url;
        if (!url) throw new GenerationProviderError("BytePlus finished without a picture.", true);
        return `${BYTEPLUS_IMAGE_PREFIX}${url}`;
      }
      const body = (await call(cfg, "contents/generations/tasks", { method: "POST", body: bytePlusVideoBody(cfg, input, mode), timeoutMs: 60_000 })) as { id?: string } | null;
      if (!body?.id) throw new GenerationProviderError("BytePlus did not return a task id.", true);
      return `${BYTEPLUS_VIDEO_PREFIX}${body.id}`;
    },

    async status(requestId): Promise<RemoteState> {
      if (requestId.startsWith(BYTEPLUS_IMAGE_PREFIX)) {
        return { status: "completed", url: requestId.slice(BYTEPLUS_IMAGE_PREFIX.length), raw: { status: "succeeded" } };
      }
      const id = requestId.slice(BYTEPLUS_VIDEO_PREFIX.length);
      return bytePlusTaskState(await call(cfg, `contents/generations/tasks/${encodeURIComponent(id)}`, { method: "GET", timeoutMs: 30_000 }));
    },
  };
}
