import { handler } from "@/lib/api";
import { revokeApiKey } from "@/lib/api-keys";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/** Turns a key off for good: your own, or anyone's in the team if you manage members. */
export const DELETE = handler<{ id: string }>({ permission: "org:read" }, async ({ principal, params, request }) => {
  return { key: await revokeApiKey(principal, params.id, { allInOrg: can(principal, "member:read") }, request) };
});
