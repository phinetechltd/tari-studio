import { z } from "zod";

import { ApiError, handler, parseBody } from "@/lib/api";
import { can } from "@/lib/rbac";
import { bringCastToLife, createThemePicture, drawAllScenes, generateAllScenes, produceAllScenes } from "@/server/stories";

export const dynamic = "force-dynamic";

const body = z.object({ action: z.enum(["draw", "redraw", "theme", "cast", "produce", "generate"]) });

/**
 * The whole story at once: "draw" a picture for every scene (charged as each starts; "redraw" draws
 * the finished ones again, in a new look), "cast" keeps every character in the library with a
 * portrait (charged as each starts), "produce" a
 * priced quote for every scene (free), "generate" every waiting quote (one press, after one credit check).
 */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const { action } = await parseBody(request, body);
  // The theme picture every scene is drawn to match (drawn again on its own; the scenes stay).
  if (action === "theme") return { story: await createThemePicture(principal, params.id, request), started: 1, note: null };
  if (action === "draw" || action === "redraw") return drawAllScenes(principal, params.id, request, { again: action === "redraw" });
  if (action === "cast") {
    if (!can(principal, "character:write")) throw new ApiError(403, "FORBIDDEN", "Your role cannot add characters.");
    return bringCastToLife(principal, params.id, request);
  }
  if (action === "produce") return produceAllScenes(principal, params.id);
  return generateAllScenes(principal, params.id);
});
