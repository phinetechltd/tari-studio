/**
 * What an API key may do. Browser-safe (the console's key page imports it);
 * the key format and hashing live in api-key-format.ts, which needs Node.
 */

export const API_KEY_SCOPES = ["FULL", "READ"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, string> = {
  FULL: "Read and write (everything your role can do)",
  READ: "Read only",
};

/** The shape of a key as the console shows it; the key itself is never in it. */
export interface ApiKeyView {
  id: string;
  name: string;
  hint: string;
  scope: ApiKeyScope;
  owner: { id: string; name: string; email: string };
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}
