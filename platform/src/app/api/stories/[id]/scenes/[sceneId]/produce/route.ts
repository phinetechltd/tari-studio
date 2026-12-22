import { handler } from "@/lib/api";
import { produceScene } from "@/server/stories";

export const dynamic = "force-dynamic";

/** Turns the scene into a priced quote in the story's Studio project. Nothing is charged until Generate. */
export const POST = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const body = (await request.json().catch(() => ({}))) as { again?: unknown; fromPicture?: unknown };
  return produceScene(principal, params.id, params.sceneId, { again: body?.again === true, ...(body?.fromPicture === false ? { fromPicture: false } : {}) });
});
