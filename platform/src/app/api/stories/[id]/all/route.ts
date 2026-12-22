import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { drawAllScenes, generateAllScenes, produceAllScenes } from "@/server/stories";

export const dynamic = "force-dynamic";

const body = z.object({ action: z.enum(["draw", "produce", "generate"]) });

/**
 * The whole story at once: "draw" a picture for every scene (charged as each starts), "produce" a
 * priced quote for every scene (free), "generate" every waiting quote (one press, after one credit check).
 */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const { action } = await parseBody(request, body);
  if (action === "draw") return drawAllScenes(principal, params.id, request);
  if (action === "produce") return produceAllScenes(principal, params.id);
  return generateAllScenes(principal, params.id);
});
