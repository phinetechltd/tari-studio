import { ApiError, handler, parseBody } from "@/lib/api";
import { generationLimitsSchema, saveGenerationLimits } from "@/server/generation-limits";

export const dynamic = "force-dynamic";

/** How many generations may render at once, in total and per model. Two-factor sign-in required. */
export const PUT = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", "Turn on two-factor sign-in before changing generation limits.");
  const input = await parseBody(request, generationLimitsSchema);
  return { limits: await saveGenerationLimits(principal, input, request) };
});
