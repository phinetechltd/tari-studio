import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { API_KEY_SCOPES } from "@/lib/api-key-scopes";
import { createApiKey, listApiKeys } from "@/lib/api-keys";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/** A person's API keys in this team; someone who manages members sees everyone's. */
export const GET = handler({ permission: "org:read" }, async ({ principal }) => {
  const allInOrg = can(principal, "member:read");
  return { keys: await listApiKeys(principal, { allInOrg }), allInOrg };
});

const CreateBody = z.object({
  name: z.string().trim().min(2, "Give the key a name, like the tool that will use it.").max(80),
  scope: z.enum(API_KEY_SCOPES).default("FULL"),
  /** Days until the key stops working; omitted means it lasts until revoked */
  expiresInDays: z.coerce.number().int().min(1).max(3650).nullable().optional(),
});

/** Mints a key. The token is in this answer only; it is never shown again. */
export const POST = handler({ permission: "org:read" }, async ({ principal, request }) => {
  const input = await parseBody(request, CreateBody);
  return createApiKey(principal, { name: input.name, scope: input.scope, expiresInDays: input.expiresInDays ?? null }, request);
});
