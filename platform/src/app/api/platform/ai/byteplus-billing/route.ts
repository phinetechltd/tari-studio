import { ApiError, handler } from "@/lib/api";
import { audit } from "@/lib/audit";
import { bytePlusBillingConfigured, bytePlusBillingSnapshot, syncBytePlusBilling } from "@/server/byteplus-billing";

export const dynamic = "force-dynamic";

/** The BytePlus account's balance and token packs, as last read from BytePlus's billing API. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => ({
  configured: await bytePlusBillingConfigured(),
  snapshot: await bytePlusBillingSnapshot(),
}));

/** Reads the balance and packs now and brings the BytePlus ledger to the account's balance. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  if (!(await bytePlusBillingConfigured())) {
    throw new ApiError(422, "VALIDATION_FAILED", "Add the BytePlus billing access key ID and secret in Settings → Deployment keys first.");
  }
  const snapshot = await syncBytePlusBilling();
  await audit({ organizationId: null, userId: principal.userId, action: "AI_CREDITS_ADJUST", entity: "ProviderCreditLedger", changes: { ledger: "BYTEPLUS", sync: true, availableUsd: snapshot.availableUsd, adjustedUsd: snapshot.adjustedUsd, error: snapshot.error }, request });
  return snapshot;
});
