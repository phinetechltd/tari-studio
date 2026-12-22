import { ApiError, handler, parseBody } from "@/lib/api";
import { aiPictures, aiPictureSchema, aiPictureStatus } from "@/server/ai-pictures";

export const dynamic = "force-dynamic";

/** The AI pictures being made for a platform template. */
export const GET = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, params }) => {
  return aiPictureStatus(principal, "template", params.id);
});

/** Paid from the platform admin's own organisation; `confirm: false` returns the cost first. */
export const POST = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", "Turn on two-factor authentication before publishing templates.");
  const input = await parseBody(request, aiPictureSchema);
  return aiPictures(principal, "template", params.id, input, request);
});
