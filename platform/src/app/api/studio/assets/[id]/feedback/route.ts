import { handler, parseBody } from "@/lib/api";
import { feedbackSchema } from "@/lib/studio-feedback";
import { recordFeedback } from "@/server/brand-memory";

export const dynamic = "force-dynamic";

/** Thumbs up or down with reasons, or keep as a favourite. It teaches the Studio about the brand. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const input = await parseBody(request, feedbackSchema);
  return recordFeedback(principal, params.id, input);
});
