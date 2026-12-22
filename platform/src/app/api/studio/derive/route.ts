import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { BUILD_ON_ACTIONS } from "@/lib/build-on";
import { orgIdOf } from "@/lib/tenant";
import { deriveQuote } from "@/server/studio";

export const dynamic = "force-dynamic";

const body = z.object({ assetId: z.string().max(40), mode: z.enum(BUILD_ON_ACTIONS) });

/** "Build on this": a quote that starts from a finished picture or clip (src/lib/build-on.ts). Nothing is charged here. */
export const POST = handler({ permission: "ai:generate" }, async ({ principal, request }) => {
  const { assetId, mode } = await parseBody(request, body);
  return deriveQuote(orgIdOf(principal), principal.userId, assetId, mode);
});
