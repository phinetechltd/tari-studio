import { PricingError, VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS, type Pricing } from "./pricing";

/**
 * The generation models, in one registry. Endpoint IDs and parameters are from
 * the Higgsfield docs (docs.higgsfield.ai, Sep 2026):
 *
 *   - Soul 2 (images): aspect 9:16, 16:9, 4:3, 3:4, 1:1, 2:3, 3:2; 720p or 1080p.
 *   - Seedance 2.5 (video): 4 to 30 s; 480p or 720p; aspect 16:9, 4:3, 1:1,
 *     3:4, 9:16, 21:9; `generate_audio` defaults on. Image-to-video and extend
 *     take a *public* source URL, so they work from generated media only.
 *
 * The aspect ratios offered are the ones both families accept.
 *
 * Modes (what the request starts from), checked against docs.higgsfield.ai on 10 Oct 2026:
 *   image        words → picture                   (Soul 2, Ideogram 4)
 *   image-edit   1–3 of your pictures → picture     (Qwen Image 3 edit: image_urls; Ideogram 4: image_url)
 *   video        words → video                     (Seedance 2.5, Wan 3.0, Kling, Hailuo)
 *   animate      one picture as the first frame    (image-to-video: image_url, optional end_image_url)
 *   reference    pictures, clips or audio as references (reference-to-video: image_urls, video_urls, audio_urls)
 *   edit         a video changed by words          (Seedance 2.5 video-edit: video_url; length follows the source)
 *   extend       a finished clip continued         (Seedance 2.5 video-extend: video_url)
 */

export type GenerationMode = "image" | "image-edit" | "video" | "animate" | "reference" | "edit" | "extend";
export type MediaType = "IMAGE" | "VIDEO";

export const ASPECT_RATIOS = ["1:1", "9:16", "16:9", "3:4", "4:3"] as const;
export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export interface ModeSpec {
  mode: GenerationMode;
  label: string;
  endpoint: string;
  media: MediaType;
  /** The kind of source asset the mode starts from, if any */
  source: MediaType | null;
  defaultAspect: AspectRatio;
  resolution: string;
}

export const MODES: Record<GenerationMode, ModeSpec> = {
  image: {
    mode: "image",
    label: "Image",
    endpoint: "higgsfield-ai/soul/v2/standard",
    media: "IMAGE",
    source: null,
    defaultAspect: "1:1",
    resolution: "1080p",
  },
  video: {
    mode: "video",
    label: "Video",
    endpoint: "bytedance/seedance-2.5/text-to-video",
    media: "VIDEO",
    source: null,
    defaultAspect: "9:16",
    resolution: "720p",
  },
  animate: {
    mode: "animate",
    label: "Animate image",
    endpoint: "bytedance/seedance-2.5/image-to-video",
    media: "VIDEO",
    source: "IMAGE",
    defaultAspect: "9:16",
    resolution: "720p",
  },
  extend: {
    mode: "extend",
    label: "Extend video",
    endpoint: "bytedance/seedance-2.5/video-extend",
    media: "VIDEO",
    source: "VIDEO",
    defaultAspect: "9:16",
    resolution: "720p",
  },
  // The next three start from files the person attached, not from an earlier result.
  "image-edit": {
    mode: "image-edit",
    label: "Image from your pictures",
    endpoint: "alibaba/qwen-image-3/edit",
    media: "IMAGE",
    source: null,
    defaultAspect: "1:1",
    resolution: "2k",
  },
  reference: {
    mode: "reference",
    label: "Video from your references",
    endpoint: "bytedance/seedance-2.5/reference-to-video",
    media: "VIDEO",
    source: null,
    defaultAspect: "9:16",
    resolution: "720p",
  },
  edit: {
    mode: "edit",
    label: "Change your video",
    endpoint: "bytedance/seedance-2.5/video-edit",
    media: "VIDEO",
    source: null,
    defaultAspect: "9:16",
    resolution: "720p",
  },
};

/** Modes that need files the person attached (pictures, a clip, audio). */
export const ATTACHMENT_MODES: readonly GenerationMode[] = ["image-edit", "reference", "edit"];

/**
 * Rules for images people upload (characters, products, brand art, template packs) that can
 * become the first frame of a generation. Higgsfield documents the accepted types
 * (JPEG, PNG, WebP, GIF) and a presigned-upload flow, but publishes no maximum size or
 * dimensions, so these limits are ours: conservative, and in this one place to change.
 */
export const INPUT_IMAGE_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  /** Shortest and longest side, in pixels */
  minSide: 300,
  maxSide: 4096,
  /** Larger images are scaled down to this before they are sent to Higgsfield */
  sendMaxSide: 2048,
  /** GIF is accepted by Higgsfield but we keep to still-photo formats */
  formats: ["image/jpeg", "image/png", "image/webp"],
  /** Pictures kept per product or character */
  perItem: 6,
  /** Pictures in a template's pack */
  perPack: 24,
} as const;

export const INPUT_IMAGE_HELP = `PNG, JPEG or WebP, up to ${INPUT_IMAGE_LIMITS.maxBytes / 1024 / 1024} MB, at least ${INPUT_IMAGE_LIMITS.minSide} px and at most ${INPUT_IMAGE_LIMITS.maxSide} px on the longest side.`;

/** Why an image of this size is refused, or null when it is fine. */
export function imageSizeProblem(width: number, height: number): string | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return "That image could not be read.";
  if (Math.min(width, height) < INPUT_IMAGE_LIMITS.minSide) {
    return `That image is too small (${width}×${height}). Use one at least ${INPUT_IMAGE_LIMITS.minSide} px on its short side.`;
  }
  if (Math.max(width, height) > INPUT_IMAGE_LIMITS.maxSide) {
    return `That image is too large (${width}×${height}). Use one no more than ${INPUT_IMAGE_LIMITS.maxSide} px on its long side.`;
  }
  return null;
}

/** The size an image is sent at: unchanged, or scaled down so its long side is at most `sendMaxSide`. */
export function sendSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= INPUT_IMAGE_LIMITS.sendMaxSide) return { width, height };
  const k = INPUT_IMAGE_LIMITS.sendMaxSide / longest;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export function isAspectRatio(v: unknown): v is AspectRatio {
  return typeof v === "string" && (ASPECT_RATIOS as readonly string[]).includes(v);
}

export interface InputArgs {
  prompt: string;
  seconds?: number;
  aspectRatio: AspectRatio;
  /** Public URL of the source image (animate) or video (extend, edit) */
  sourceUrl?: string;
  /** The last frame of an image-to-video (animate) */
  endImageUrl?: string;
  /** Reference pictures, clips and audio the person attached (public provider URLs) */
  imageUrls?: string[];
  videoUrls?: string[];
  audioUrls?: string[];
}

/** What a model avoids drawing, for the families that take a negative prompt (Qwen Image 3). */
export const QUALITY_NEGATIVE = "deformed or extra fingers, fused fingers, distorted hands, garbled or misspelled text, gibberish letters, watermark, blurry face";

// ── model families ────────────────────────────────────────────────────────
//
// A platform admin manages the catalogue (AiModel rows); the family says which
// request body a model takes and what it accepts. Formats from docs.higgsfield.ai
// (3 Oct 2026):
//
//   - Kling 3.0 standard: 3 to 15 s; text-to-video takes 16:9, 9:16 or 1:1;
//     `sound` "on" or "off"; image-to-video takes `image_url`.
//   - Hailuo 2.3 standard: 6 or 10 s only, 768p, no aspect ratio and no sound;
//     `prompt_optimizer` defaults on; image-to-video takes `image_url`.

//   - Wan 3.0 (alibaba/wan-3.0/…): 2 to 30 s, 480p/720p/1080p, generate_audio;
//     image-to-video takes image_url and an optional end_image_url; reference-to-video
//     takes up to 10 image_urls, 5 video_urls and 5 audio_urls (30 s in total).
//   - Seedance 2.5 reference-to-video (up to 30 images, 10 clips, 10 audio) and
//     video-edit (video_url; no duration: it follows the source). Only text-to-video
//     takes output_format; the others reject unknown fields.
//   - Ideogram 4 (ideogram/v4.0): sharp, correctly spelled text; prompt up to 2,048
//     characters; one optional image_url reference.
//   - Qwen Image 3 edit (alibaba/qwen-image-3/edit): 1 to 3 image_urls, negative_prompt.

export type ModelFamily = "soul" | "seedance" | "kling" | "hailuo" | "wan" | "ideogram" | "qwen";
export const MODEL_FAMILIES = ["soul", "seedance", "kling", "hailuo", "wan", "ideogram", "qwen"] as const;

export type SecondsRule = { min: number; max: number } | { choices: readonly number[] };

export interface FamilySpec {
  name: string;
  media: MediaType;
  /** The modes the family can serve */
  modes: readonly GenerationMode[];
  /** Video lengths it accepts */
  seconds: SecondsRule | null;
  /** Shapes it accepts for text-to-video and images; null = the model picks */
  aspects: readonly AspectRatio[] | null;
  resolution: string;
  sound: boolean;
  /** How many attached files a request may carry, by kind */
  refs?: { images: number; videos: number; audios: number };
  /** Longest prompt the model takes */
  maxPrompt?: number;
}

export const FAMILIES: Record<ModelFamily, FamilySpec> = {
  soul: { name: "Soul", media: "IMAGE", modes: ["image"], seconds: null, aspects: ASPECT_RATIOS, resolution: "1080p", sound: false },
  seedance: {
    name: "Seedance",
    media: "VIDEO",
    modes: ["video", "animate", "reference", "edit", "extend"],
    seconds: { min: VIDEO_MIN_SECONDS, max: VIDEO_MAX_SECONDS },
    aspects: ASPECT_RATIOS,
    resolution: "720p",
    sound: true,
    refs: { images: 30, videos: 9, audios: 10 },
  },
  wan: {
    name: "Wan 3.0",
    media: "VIDEO",
    modes: ["video", "animate", "reference"],
    seconds: { min: 2, max: 30 },
    aspects: ASPECT_RATIOS,
    resolution: "720p",
    sound: true,
    refs: { images: 10, videos: 5, audios: 5 },
  },
  ideogram: { name: "Ideogram 4", media: "IMAGE", modes: ["image", "image-edit"], seconds: null, aspects: ASPECT_RATIOS, resolution: "auto", sound: false, refs: { images: 1, videos: 0, audios: 0 }, maxPrompt: 2048 },
  qwen: { name: "Qwen Image 3", media: "IMAGE", modes: ["image-edit"], seconds: null, aspects: ASPECT_RATIOS, resolution: "2k", sound: false, refs: { images: 3, videos: 0, audios: 0 } },
  kling: {
    name: "Kling",
    media: "VIDEO",
    modes: ["video", "animate"],
    seconds: { min: 3, max: 15 },
    aspects: ["1:1", "9:16", "16:9"],
    resolution: "720p",
    sound: true,
  },
  hailuo: { name: "Hailuo", media: "VIDEO", modes: ["video", "animate"], seconds: { choices: [6, 10] }, aspects: null, resolution: "768p", sound: false },
};

/**
 * Whether a family can start from a picture (image-to-video, `image_url`). Higgsfield's
 * text-to-image endpoint (Soul) has no reference-image input in its public schema, so
 * for images the brand, product, character and template reach the model as words only.
 */
export function supportsStartImage(family: ModelFamily): boolean {
  return FAMILIES[family].modes.includes("animate");
}

export function isModelFamily(v: unknown): v is ModelFamily {
  return typeof v === "string" && (MODEL_FAMILIES as readonly string[]).includes(v);
}

/** A catalogue entry as the app uses it (an AiModel row, or a built-in fallback). */
export interface CatalogueModel {
  key: string;
  label: string;
  family: ModelFamily;
  media: MediaType;
  endpoints: Partial<Record<GenerationMode, string>>;
  enabled: boolean;
  defaultFor: GenerationMode[];
  /** Customer credits per image; null = the price list's image rate */
  creditsPerImage: number | null;
  /** Customer credits per started step of video; null = the price list's video rate */
  creditsPerStep: number | null;
  providerMilliCreditsHint: number | null;
  description: string | null;
  sortOrder: number;
}

/**
 * A model as a customer's browser gets it: what it makes (kinds, lengths, shapes) and
 * what it costs. Never the provider's endpoints or the engine family behind it: those
 * stay on the server and on platform-admin pages (AK1 and AK2 are names, not engines).
 */
export interface CustomerModel {
  key: string;
  label: string;
  media: MediaType;
  /** The kinds of generation it makes */
  modes: GenerationMode[];
  enabled: boolean;
  defaultFor: GenerationMode[];
  creditsPerImage: number | null;
  creditsPerStep: number | null;
  description: string | null;
  sortOrder: number;
  seconds: SecondsRule | null;
  aspects: readonly AspectRatio[] | null;
}

export function toCustomerModel(m: CatalogueModel): CustomerModel {
  const spec = FAMILIES[m.family];
  return {
    key: m.key,
    label: m.label,
    media: m.media,
    modes: (Object.keys(m.endpoints) as GenerationMode[]).filter((mode) => Boolean(m.endpoints[mode])),
    enabled: m.enabled,
    defaultFor: m.defaultFor,
    creditsPerImage: m.creditsPerImage,
    creditsPerStep: m.creditsPerStep,
    description: m.description,
    sortOrder: m.sortOrder,
    seconds: spec.seconds,
    aspects: spec.aspects,
  };
}

/**
 * What the Studio used before the catalogue existed; also the answer when the table is empty.
 * Labels say what a model does (customers never see the provider's product names).
 */
export const BUILT_IN_MODELS: CatalogueModel[] = [
  {
    key: "soul-2",
    label: "Studio Photo",
    family: "soul",
    media: "IMAGE",
    endpoints: { image: MODES.image.endpoint },
    enabled: true,
    defaultFor: ["image"],
    creditsPerImage: null,
    creditsPerStep: null,
    providerMilliCreditsHint: null,
    description: "Photoreal stills and posters at 1080p, in any social shape.",
    sortOrder: 10,
  },
  {
    key: "seedance-2.5",
    label: "Studio Motion",
    family: "seedance",
    media: "VIDEO",
    endpoints: {
      video: MODES.video.endpoint,
      animate: MODES.animate.endpoint,
      reference: MODES.reference.endpoint,
      edit: MODES.edit.endpoint,
      extend: MODES.extend.endpoint,
    },
    enabled: true,
    defaultFor: ["video", "animate", "reference", "edit", "extend"],
    creditsPerImage: null,
    creditsPerStep: null,
    providerMilliCreditsHint: null,
    description: "4 to 30 seconds at 720p, with sound. Also changes and extends clips.",
    sortOrder: 20,
  },
  {
    key: "qwen-image-3",
    label: "Studio Remix (from your pictures)",
    family: "qwen",
    media: "IMAGE",
    endpoints: { "image-edit": MODES["image-edit"].endpoint },
    enabled: true,
    defaultFor: ["image-edit"],
    creditsPerImage: null,
    creditsPerStep: null,
    providerMilliCreditsHint: null,
    description: "A new picture from one to three of your pictures, keeping faces and products.",
    sortOrder: 14,
  },
];

/** The lengths a family accepts, in words: "3 to 15 s" or "6 or 10 s". */
export function secondsLabel(rule: SecondsRule | null): string {
  if (!rule) return "";
  if ("choices" in rule) {
    const all = rule.choices.map(String);
    return `${all.length > 1 ? `${all.slice(0, -1).join(", ")} or ` : ""}${all[all.length - 1]} s`;
  }
  return `${rule.min} to ${rule.max} s`;
}

export function secondsAllowed(rule: SecondsRule | null, seconds: number): boolean {
  if (!rule) return true;
  if (!Number.isInteger(seconds)) return false;
  return "choices" in rule ? rule.choices.includes(seconds) : seconds >= rule.min && seconds <= rule.max;
}

/** The nearest length a family accepts (a quote moved to another model keeps roughly its length). */
export function fitSeconds(rule: SecondsRule | null, seconds: number): number {
  if (!rule) return seconds;
  if ("choices" in rule) {
    return [...rule.choices].sort((a, b) => Math.abs(a - seconds) - Math.abs(b - seconds) || a - b)[0]!;
  }
  return Math.min(rule.max, Math.max(rule.min, Math.round(seconds)));
}

/**
 * A quote's length and shape moved onto another model: the nearest length it
 * accepts, and the nearest shape it makes (vertical stays vertical).
 */
export function fitQuote(
  family: ModelFamily,
  mode: GenerationMode,
  seconds: number | null,
  aspectRatio: AspectRatio,
): { seconds: number | null; aspectRatio: AspectRatio } {
  const spec = FAMILIES[family];
  const s = spec.media === "VIDEO" ? fitSeconds(spec.seconds, seconds ?? 10) : null;
  if (MODES[mode].source || !spec.aspects || spec.aspects.includes(aspectRatio)) return { seconds: s, aspectRatio };
  const near: Record<AspectRatio, AspectRatio[]> = {
    "1:1": ["1:1"],
    "9:16": ["9:16", "3:4"],
    "3:4": ["3:4", "9:16"],
    "16:9": ["16:9", "4:3"],
    "4:3": ["4:3", "16:9"],
  };
  const pick = near[aspectRatio].find((a) => spec.aspects!.includes(a)) ?? spec.aspects[0]!;
  return { seconds: s, aspectRatio: pick };
}

function lengthError(rule: SecondsRule | null): string {
  return `Video length must be ${secondsLabel(rule).replace(/ s$/, " seconds")}`;
}

/** The request body for a model family and mode. Throws on a request the model cannot take. */
export function buildModelInput(family: ModelFamily, mode: GenerationMode, args: InputArgs): Record<string, unknown> {
  const spec = FAMILIES[family];
  const prompt = args.prompt.trim();
  if (!prompt) throw new Error("A prompt is required");
  if (!spec.modes.includes(mode)) throw new Error(`This model cannot make "${MODES[mode].label.toLowerCase()}". Pick another model`);
  if (spec.maxPrompt && prompt.length > spec.maxPrompt) throw new Error(`This model takes prompts up to ${spec.maxPrompt.toLocaleString("en-KE")} characters`);
  const images = (args.imageUrls ?? []).filter(Boolean);
  const videos = (args.videoUrls ?? []).filter(Boolean);
  const audios = (args.audioUrls ?? []).filter(Boolean);
  const limits = spec.refs ?? { images: 0, videos: 0, audios: 0 };
  if (images.length > limits.images || videos.length > limits.videos || audios.length > limits.audios) {
    throw new Error(`This model takes up to ${limits.images} pictures, ${limits.videos} clips and ${limits.audios} audio files`);
  }

  if (spec.media === "IMAGE") {
    if (mode === "image-edit" && images.length === 0) throw new Error(`${MODES[mode].label} needs at least one picture`);
    if (family === "qwen") {
      return { prompt, image_urls: images, aspect_ratio: args.aspectRatio, resolution: "2k", negative_prompt: QUALITY_NEGATIVE };
    }
    if (family === "ideogram") {
      return { prompt, aspect_ratio: args.aspectRatio, rendering_speed: "QUALITY", ...(mode === "image-edit" ? { image_url: images[0], image_weight: 60 } : {}) };
    }
    // Soul: the prompt the director wrote is sent as it is (Higgsfield's own enhancer would rewrite it again).
    return { prompt, aspect_ratio: args.aspectRatio, resolution: spec.resolution, enhance_prompt: false, batch_size: 1 };
  }

  const source = MODES[mode].source;
  if (source && !args.sourceUrl) throw new Error(`${MODES[mode].label} needs a source ${source === "IMAGE" ? "image" : "video"}`);
  if (mode === "edit" && !args.sourceUrl) throw new Error("Changing a video needs the video");
  if (mode === "reference" && images.length + videos.length + audios.length === 0) throw new Error(`${MODES[mode].label} needs at least one picture, clip or audio file`);
  // Video edit takes its length from the source clip; every other video mode has one.
  const seconds = mode === "edit" ? null : (args.seconds ?? fitSeconds(spec.seconds, 5));
  if (seconds !== null && !secondsAllowed(spec.seconds, seconds)) throw new Error(lengthError(spec.seconds));
  if ((mode === "video" || mode === "reference") && spec.aspects && !spec.aspects.includes(args.aspectRatio)) {
    throw new Error(`This model makes ${spec.aspects.join(", ")} videos`);
  }
  const refs = { ...(images.length ? { image_urls: images } : {}), ...(videos.length ? { video_urls: videos } : {}), ...(audios.length ? { audio_urls: audios } : {}) };

  if (family === "kling") {
    const common = { prompt, duration: seconds, sound: "on" };
    return mode === "video" ? { ...common, aspect_ratio: args.aspectRatio } : { ...common, image_url: args.sourceUrl };
  }
  if (family === "hailuo") {
    const common = { prompt, duration: seconds, prompt_optimizer: true };
    return mode === "video" ? common : { ...common, image_url: args.sourceUrl };
  }
  if (family === "wan") {
    const common = { prompt, duration: seconds, resolution: spec.resolution, generate_audio: true };
    if (mode === "video") return { ...common, aspect_ratio: args.aspectRatio };
    if (mode === "animate") return { ...common, image_url: args.sourceUrl, ...(args.endImageUrl ? { end_image_url: args.endImageUrl } : {}) };
    return { ...common, aspect_ratio: args.aspectRatio, ...refs };
  }

  // Seedance 2.5: each workflow has its own closed schema (unknown fields are rejected).
  const base = { prompt, resolution: spec.resolution, generate_audio: true };
  if (mode === "video") return { ...base, duration: seconds, aspect_ratio: args.aspectRatio, output_format: "mp4" };
  if (mode === "animate") return { ...base, duration: seconds, image_url: args.sourceUrl, ...(args.endImageUrl ? { end_image_url: args.endImageUrl } : {}) };
  if (mode === "reference") return { ...base, duration: seconds, aspect_ratio: args.aspectRatio, ...refs };
  if (mode === "edit") return { ...base, video_url: args.sourceUrl, ...refs };
  return { ...base, duration: seconds, video_url: args.sourceUrl, ...refs };
}

/** The request body Higgsfield expects for a mode on the built-in models (Soul 2, Seedance 2.5). */
export function buildInput(mode: GenerationMode, args: InputArgs): Record<string, unknown> {
  return buildModelInput(MODES[mode].media === "IMAGE" ? "soul" : "seedance", mode, args);
}

/**
 * Credits a generation costs on a model: its own rate when the admin set one,
 * otherwise the price list's (an image; or per started step of video).
 */
export function modelCredits(
  p: Pricing,
  model: Pick<CatalogueModel, "family" | "creditsPerImage" | "creditsPerStep">,
  seconds?: number,
): number {
  return creditsFor(p, FAMILIES[model.family], model, seconds);
}

/** The same price from what a model makes (the browser's CustomerModel carries no family). */
export function creditsFor(
  p: Pricing,
  spec: { media: MediaType; seconds: SecondsRule | null },
  model: { creditsPerImage: number | null; creditsPerStep: number | null },
  seconds?: number,
): number {
  if (spec.media === "IMAGE") return model.creditsPerImage ?? p.imageCredits;
  const s = seconds ?? fitSeconds(spec.seconds, 5);
  if (!secondsAllowed(spec.seconds, s)) throw new PricingError(`${lengthError(spec.seconds)} on this model`);
  return Math.ceil(s / p.videoStepSeconds) * (model.creditsPerStep ?? p.videoCreditsPerStep);
}

/** Pulls the output URL out of a completed status response (image or video). */
export function outputUrl(body: unknown): string | null {
  const b = body as {
    video?: { url?: string };
    images?: Array<{ url?: string }>;
    image?: string | { url?: string };
    result?: { video_url?: string; url?: string };
  } | null;
  if (!b) return null;
  if (b.video?.url) return b.video.url;
  if (Array.isArray(b.images) && b.images[0]?.url) return b.images[0].url;
  if (typeof b.image === "string") return b.image;
  if (b.image && typeof b.image === "object" && b.image.url) return b.image.url;
  return b.result?.video_url ?? b.result?.url ?? null;
}

export type RemoteStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled";

/** Normalises the status words Higgsfield uses across endpoints. */
export function normaliseStatus(raw: unknown): RemoteStatus {
  const s = String(raw ?? "").toLowerCase();
  if (s === "completed" || s === "succeeded" || s === "success") return "completed";
  if (s === "failed" || s === "error") return "failed";
  if (s === "nsfw") return "nsfw";
  if (s === "canceled" || s === "cancelled") return "canceled";
  if (s === "in_progress" || s === "processing" || s === "running") return "in_progress";
  return "queued";
}
