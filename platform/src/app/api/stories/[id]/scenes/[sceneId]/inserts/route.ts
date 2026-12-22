import { ApiError, handler } from "@/lib/api";
import { addSceneInsert } from "@/server/film";
import { getStory } from "@/server/stories";

export const dynamic = "force-dynamic";

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Puts a picture or clip into the scene: multipart with `file` (and optional `at`, `seconds`), or
 * JSON `{ assetId, at?, seconds? }` for something from the library. Free.
 */
export const POST = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File)) throw new ApiError(422, "VALIDATION_FAILED", "Choose a picture or clip to add.");
    await addSceneInsert(principal, params.id, params.sceneId, { file, at: num(form.get("at")), seconds: num(form.get("seconds")) });
  } else {
    const body = (await request.json().catch(() => ({}))) as { assetId?: unknown; at?: unknown; seconds?: unknown };
    await addSceneInsert(principal, params.id, params.sceneId, { assetId: typeof body.assetId === "string" ? body.assetId.slice(0, 40) : null, at: num(body.at), seconds: num(body.seconds) });
  }
  return { story: await getStory(principal, params.id) };
});
