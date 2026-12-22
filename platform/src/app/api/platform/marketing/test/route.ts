import { z } from "zod";

import { ApiError, handler, parseBody } from "@/lib/api";
import { hit } from "@/lib/ratelimit";
import { sendTest } from "@/server/marketing-campaigns";
import { templateInputSchema } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

const body = z.object({ content: templateInputSchema.omit({ name: true }), contactId: z.string().max(40).nullish() });

/** Sends the design to the signed-in admin, so they see it in a real inbox before sending. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const limit = await hit(`marketing-test:${principal.userId}`, { limit: 30, windowSec: 3600 });
  if (!limit.allowed) throw new ApiError(429, "RATE_LIMITED", "Test emails are limited to 30 an hour.");
  const input = await parseBody(request, body);
  return sendTest(principal, input.content, input.contactId);
});
