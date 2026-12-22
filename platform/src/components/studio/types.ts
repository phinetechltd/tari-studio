/** Shapes the Studio's API returns (see src/server/studio.ts and src/server/generation.ts). */

import type { BuildOnAction } from "@/lib/build-on";
import type { GenerationMode } from "@/lib/generation-models";
import type { StudioChoices, VideoScript } from "@/lib/prompt-recipes";
import type { AttachmentKind } from "@/lib/studio-routing";
import type { StudioContext } from "@/lib/studio-context";

export interface AssetView {
  id: string;
  status: "GENERATING" | "READY" | "FAILED" | string;
  /** While generating: waiting for a free slot, starting, or rendering */
  stage?: "queued" | "starting" | "rendering" | null;
  mediaType: "IMAGE" | "VIDEO" | string;
  mode: string;
  /** What was sent to the model */
  prompt: string;
  /** The person's own words, when they differ from what was sent */
  userPrompt?: string | null;
  /** Who wrote the prompt that was sent: the AI director, the composed words, or the person's exact words */
  promptSource?: "director" | "composed" | "exact" | null;
  /** A video's script (approved by the person, or written by the director) */
  script?: VideoScript | null;
  /** How many attached files were sent with it */
  attachedFiles?: number;
  durationSeconds: number | null;
  aspectRatio: string | null;
  tokensCharged: number;
  error: string | null;
  threadId: string | null;
  orderId: string | null;
  parentAssetId: string | null;
  canDerive: boolean;
  fileUrl: string | null;
  downloadCount: number;
  createdAt: string;
  readyAt: string | null;
}

export interface QuoteMeta {
  mode: GenerationMode;
  prompt: string;
  seconds: number | null;
  aspectRatio: string;
  parentAssetId: string | null;
  /** The catalogue model it runs on (src/server/ai-models.ts) */
  modelKey?: string | null;
  brandId?: string | null;
  productId?: string | null;
  templateId?: string | null;
  characterIds?: string[];
  /** The picture a video starts from (null = words only) */
  startImage?: { source: string; id: string } | null;
  /** Names and the starting picture, written when the quote was made */
  using?: { labels: string[]; start: { thumb: string; label: string } | null };
  /** Style, shot, camera, platform, things to avoid, "my exact words" */
  choices?: StudioChoices | null;
  /** "Improve": the result being improved and what to change */
  revision?: { fromAssetId: string; change: string } | null;
  /** Files attached to the message */
  attachments?: AttachedFile[];
  /** How the attachments changed the kind of generation */
  routeNote?: string | null;
  /** Earlier media from this project the words pointed back to, in a sentence */
  refsNote?: string | null;
  /** When the model takes fewer files than were attached */
  fitNote?: string | null;
  /** The script the video follows (from /script) */
  script?: VideoScript | null;
  /** A /script the worker is still writing */
  pending?: boolean;
  /** Made with "Build on this" from an earlier result */
  buildOn?: BuildOnAction | null;
}

/** A file attached in the Studio (src/server/studio-attachments.ts). */
export interface AttachedFile {
  id: string;
  kind: AttachmentKind;
  name: string;
  durationSeconds: number | null;
  /** Set on a fresh upload; otherwise /api/studio/attachments/{id} */
  url?: string;
}

/** The signed-in person's feedback on a result (src/server/brand-memory.ts). */
export interface FeedbackView {
  rating: "UP" | "DOWN" | null;
  reasons: string[];
  kept: boolean;
}

export interface MessageView {
  id: string;
  role: "USER" | "ASSISTANT" | string;
  kind: "TEXT" | "QUOTE" | "GENERATION" | "SCRIPT" | string;
  body: string;
  meta: QuoteMeta | null;
  asset: AssetView | null;
  feedback?: FeedbackView | null;
  createdAt: string;
}

export interface ThreadSummary {
  id: string;
  title: string;
  updatedAt: string;
  archived: boolean;
  clips: number;
}

export interface ThreadOrder {
  id: string;
  number: string;
  status: string;
  customerName: string;
  kind: string;
  imageTokens: number;
  videoSeconds: number;
  brief: string;
}

export interface ThreadDetail {
  thread: { id: string; title: string; archived: boolean; memory?: string | null };
  /** The pickers and choices the project used last */
  context?: (Partial<StudioContext> & { choices?: StudioChoices | null }) | null;
  order: ThreadOrder | null;
  messages: MessageView[];
}

/** The organisation's credit wallet (src/server/credits.ts). */
export interface Balances {
  credits: number;
  unmetered: boolean;
}
