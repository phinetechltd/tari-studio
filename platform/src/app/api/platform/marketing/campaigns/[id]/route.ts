import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { campaignDetail, cancelCampaign } from "@/server/marketing-campaigns";

export const dynamic = "force-dynamic";

const STATUSES = ["QUEUED", "SENDING", "SENT", "FAILED", "SKIPPED"];

/** A campaign's progress and its recipients (filter by status, paged). */
export const GET = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ params, searchParams }) => {
  const status = searchParams.get("status");
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  return campaignDetail(params.id, status && STATUSES.includes(status) ? status : undefined, page);
});

/** Stops a campaign: emails not sent yet are skipped. */
export const PATCH = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => {
  await parseBody(request, z.object({ action: z.literal("cancel") }));
  return cancelCampaign(principal, params.id, request);
});
