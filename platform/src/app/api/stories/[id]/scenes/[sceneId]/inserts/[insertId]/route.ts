import { ApiError, handler } from "@/lib/api";
import { db } from "@/lib/db";
import { editOf } from "@/lib/film";
import { orgIdOf } from "@/lib/tenant";
import { serveFile } from "@/server/storage";

export const dynamic = "force-dynamic";

/** A picture or clip uploaded into a scene (a library result is served from the library). */
export const GET = handler<{ id: string; sceneId: string; insertId: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const organizationId = orgIdOf(principal);
  const row = await db.storyScene.findFirst({ where: { id: params.sceneId, storyId: params.id, organizationId }, select: { edit: true } });
  const ins = row ? editOf(row.edit).inserts.find((x) => x.id === params.insertId) : undefined;
  if (!ins || ins.source !== "upload" || !ins.ref.startsWith(`stories/${organizationId}/${params.id}/inserts/`)) throw new ApiError(404, "NOT_FOUND", "File not found.");
  return serveFile(ins.ref, request);
});
