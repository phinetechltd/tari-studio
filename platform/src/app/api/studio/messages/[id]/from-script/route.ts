import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { orgIdOf } from "@/lib/tenant";
import { quoteFromScript } from "@/server/studio";

export const dynamic = "force-dynamic";

/** The script, when the person edited it before making the video (checked in quoteFromScript). */
const body = z.object({ script: z.unknown().optional() });

/** "Make this video": a quote for a video that follows the script. Nothing is charged until Generate. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const input = await parseBody(request, body);
  return quoteFromScript(orgIdOf(principal), params.id, input.script);
});
