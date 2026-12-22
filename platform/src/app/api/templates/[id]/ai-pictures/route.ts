import { ApiError, handler, parseBody } from "@/lib/api";
import { can } from "@/lib/rbac";
import { aiPictures, aiPictureSchema, aiPictureStatus } from "@/server/ai-pictures";

export const dynamic = "force-dynamic";

/** The AI pictures being made for one of the organisation's templates. */
export const GET = handler<{ id: string }>({ permission: "template:write" }, async ({ principal, params }) => {
  return aiPictureStatus(principal, "template", params.id);
});

/** `confirm: false` returns the cost; `confirm: true` (after the person accepts it) makes the pictures. */
export const POST = handler<{ id: string }>({ permission: "template:write" }, async ({ principal, request, params }) => {
  if (!can(principal, "ai:generate")) throw new ApiError(403, "FORBIDDEN", "Your role cannot spend credits on generations.");
  const input = await parseBody(request, aiPictureSchema);
  return aiPictures(principal, "template", params.id, input, request);
});
