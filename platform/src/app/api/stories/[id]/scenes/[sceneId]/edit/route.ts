import { handler } from "@/lib/api";
import { updateSceneEdit } from "@/server/film";
import { getStory } from "@/server/stories";

export const dynamic = "force-dynamic";

/** A scene's film edit: in the film or not, seconds trimmed from each end, and when its inserts play (or `inserts` without one to remove it). */
export const PATCH = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const body = await request.json().catch(() => ({}));
  await updateSceneEdit(principal, params.id, params.sceneId, body);
  return { story: await getStory(principal, params.id) };
});
