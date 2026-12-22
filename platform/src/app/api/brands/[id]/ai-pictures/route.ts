import { ApiError, handler, parseBody } from "@/lib/api";
import { can } from "@/lib/rbac";
import { aiPictures, aiPictureSchema, aiPictureStatus } from "@/server/ai-pictures";

export const dynamic = "force-dynamic";

/** The pictures being made for this brand (the brand page follows them until they finish). */
export const GET = handler<{ id: string }>({ permission: "brand:write" }, async ({ principal, params }) => {
  return aiPictureStatus(principal, "brand", params.id);
});

/** "Create image": `confirm: false` returns the cost; `confirm: true` (after the person accepts it) makes the pictures. */
export const POST = handler<{ id: string }>({ permission: "brand:write" }, async ({ principal, request, params }) => {
  if (!can(principal, "ai:generate")) throw new ApiError(403, "FORBIDDEN", "Your role cannot spend credits on generations.");
  const input = await parseBody(request, aiPictureSchema);
  return aiPictures(principal, "brand", params.id, input, request);
});
