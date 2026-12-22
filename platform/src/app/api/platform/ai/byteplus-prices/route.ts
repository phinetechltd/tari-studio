import { ApiError, handler } from "@/lib/api";
import { getBytePlusPrices, saveBytePlusPrices } from "@/server/ai-credits";

export const dynamic = "force-dynamic";

/** The rates finished BytePlus renders are costed at: US$ per picture, and per million video tokens. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => getBytePlusPrices());

export const PUT = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", "Turn on two-factor authentication before changing AI prices.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "We could not read that request. Refresh the page and try again.");
  }
  return saveBytePlusPrices(principal, body, request);
});
