import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { orgIdOf } from "@/lib/tenant";
import { postMessage } from "@/server/studio";

export const dynamic = "force-dynamic";

const body = z.object({
  text: z.string().trim().min(1).max(2000, "Keep the description under 2,000 characters."),
  parentAssetId: z.string().max(64).optional(),
  templateId: z.string().max(64).nullable().optional(),
  characterIds: z.array(z.string().max(64)).max(3).optional(),
  campaignId: z.string().max(64).nullable().optional(),
  brandId: z.string().max(64).nullable().optional(),
  productId: z.string().max(64).nullable().optional(),
  startImage: z.object({ source: z.enum(["product", "character", "brand", "template"]), id: z.string().min(1).max(64) }).nullable().optional(),
  /** Files uploaded to this project first (POST /api/studio/threads/:id/attachments) */
  attachmentIds: z.array(z.string().min(1).max(64)).max(10, "Attach at most 10 files to one message.").optional(),
});

/** A user turn. The reply is a quote (or a script); nothing is generated or charged until Generate is pressed. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const input = await parseBody(request, body);
  return postMessage(orgIdOf(principal), params.id, input.text, {
    parentAssetId: input.parentAssetId,
    attachmentIds: input.attachmentIds,
    context: {
      templateId: input.templateId,
      characterIds: input.characterIds,
      campaignId: input.campaignId,
      brandId: input.brandId,
      productId: input.productId,
      startImage: input.startImage,
    },
  });
});
