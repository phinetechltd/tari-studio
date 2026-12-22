import { ApiError, handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { retryDead } from "@/server/jobs";

export const dynamic = "force-dynamic";

/** Runs a job that ran out of attempts once more (handlers are idempotent, so a replay is safe). */
export const POST = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, params, request }) => {
  const ok = await retryDead(params.id);
  if (!ok) throw new ApiError(409, "CONFLICT", "That job is no longer waiting for a retry. Refresh the page.");
  await audit({ organizationId: null, userId: principal.userId, action: "JOB_RETRY", entity: "Job", entityId: params.id, request });
  return { retried: true };
});
