import { handler, parseBody } from "@/lib/api";
import { z } from "zod";

import { rewriteScene, updateScene } from "@/server/stories";

export const dynamic = "force-dynamic";

/** Edits a scene's fields directly. */
export const PATCH = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const body = await request.json().catch(() => null);
  return { story: await updateScene(principal, params.id, params.sceneId, body) };
});

const Rewrite = z.object({ change: z.string().trim().min(3).max(1000) });

/** Has the writer rewrite the scene as asked (uses the AI writing allowance). */
export const POST = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const { change } = await parseBody(request, Rewrite);
  return { story: await rewriteScene(principal, params.id, params.sceneId, change) };
});
