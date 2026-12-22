import { z } from "zod";

import { ApiError, handler, parseBody } from "@/lib/api";
import { isLedgerKey } from "@/lib/provider-ledgers";
import { adjustProviderCredits, providerBalance, recordTopUp } from "@/server/ai-credits";

export const dynamic = "force-dynamic";

/** A platform's balance as this deployment has recorded it (?ledger=byteplus; Higgsfield by default). */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async ({ request }) => {
  const asked = new URL(request.url).searchParams.get("ledger")?.toUpperCase();
  return providerBalance(isLedgerKey(asked) ? asked : "HIGGSFIELD");
});

const body = z.object({ action: z.enum(["topup", "adjust"]) }).passthrough();

/** Records a top-up (Higgsfield credits, or dollars added to BytePlus; `ledger` picks which), or an adjustment to match the console. Audited. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", "Turn on two-factor authentication before changing AI credits.");
  const { action, ...rest } = await parseBody(request, body);
  return action === "topup" ? recordTopUp(principal, rest, request) : adjustProviderCredits(principal, rest, request);
});
