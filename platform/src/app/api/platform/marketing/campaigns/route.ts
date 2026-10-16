import { ApiError, handler, parseBody } from "@/lib/api";
import { campaignInputSchema, createCampaign, listCampaigns } from "@/server/marketing-campaigns";

export const dynamic = "force-dynamic";

export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => ({ campaigns: await listCampaigns() }));

/** Creates a campaign (or a single email) and queues it. Bulk sends need two-factor sign-in. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, campaignInputSchema);
  if (input.audience && !principal.mfa) throw new ApiError(403, "MFA_REQUIRED", "Turn on two-factor sign-in (Security) before sending to many people at once.");
  return createCampaign(principal, input, request);
});
