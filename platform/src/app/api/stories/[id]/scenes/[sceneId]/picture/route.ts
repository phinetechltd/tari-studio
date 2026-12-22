import { ApiError, handler } from "@/lib/api";
import { createScenePicture } from "@/server/stories";

export const dynamic = "force-dynamic";

/** "Create picture": one picture for the scene from the story's characters, setting, mood and style. Charged like any picture. */
export const POST = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  if (!principal.organizationId) throw new ApiError(422, "VALIDATION_FAILED", "Pictures are paid for from an organisation's credits.");
  return { story: await createScenePicture(principal, params.id, params.sceneId, request) };
});
