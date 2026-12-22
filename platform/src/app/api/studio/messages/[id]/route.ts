import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { studioChoicesSchema } from "@/lib/prompt-recipes";
import { orgIdOf } from "@/lib/tenant";
import { messageDetail, updateQuote } from "@/server/studio";

export const dynamic = "force-dynamic";

/** Polled while a generation runs. */
export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params }) => {
  return messageDetail(orgIdOf(principal), params.id, principal.userId);
});

const patch = z.object({
  seconds: z.number().int().optional(),
  aspectRatio: z.string().max(8).optional(),
  prompt: z.string().max(2000).optional(),
  mode: z.enum(["image", "video"]).optional(),
  modelKey: z.string().min(1).max(60).optional(),
  /** Style, shot, camera, platform, things to avoid, "my exact words" */
  choices: studioChoicesSchema.optional(),
  /** Takes one file off the quote (an attached one, or one picked from the project's earlier media) */
  removeAttachment: z.string().min(1).max(40).optional(),
});

/** Adjusts a quote before it is generated. */
export const PATCH = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const input = await parseBody(request, patch);
  return updateQuote(orgIdOf(principal), params.id, input);
});
