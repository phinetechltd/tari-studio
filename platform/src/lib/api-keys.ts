import "server-only";

import { hashApiKey, isReadPermission, mintApiKey } from "./api-key-format";
import { API_KEY_SCOPES, type ApiKeyScope, type ApiKeyView } from "./api-key-scopes";
import { ApiError } from "./api";
import { audit } from "./audit";
import { db } from "./db";
import { env } from "./env";
import { ALL_PERMISSIONS, ROLES, type Permission, type Principal, type Role } from "./rbac";

/**
 * API keys: how a program or an AI tool (through the MCP server) acts inside
 * one organisation.
 *
 * A key is minted for the signed-in person, in the team they are working in,
 * and resolves to a Principal exactly as their session would, with three
 * differences:
 *
 *  - `mfa` is always false, so the permissions that need two-factor sign-in
 *    (connecting channels, approving content, managing people) are refused: a
 *    leaked key can never take over a client's public accounts;
 *  - a READ key narrows the role to its read permissions (`allowedPermissions`);
 *  - `via` is "api_key", so a handler can word a refusal for a program, and
 *    the key-management routes can refuse a key that tries to mint keys.
 *
 * Everything else (role, module licences, suspension, membership) is read live
 * on every request, so removing the person or revoking the key takes effect at
 * once. Only the hash of a key is stored; the key is shown once, when made.
 */

export const MAX_KEYS_PER_USER_PER_ORG = 10;

const ORG_ROLES = new Set<string>(ROLES.filter((r) => r !== "SUPER_ADMIN"));
const KNOWN_PERMISSIONS = new Set<string>(ALL_PERMISSIONS);
const READ_PERMISSIONS: ReadonlySet<Permission> = new Set(ALL_PERMISSIONS.filter(isReadPermission));

/** How often lastUsedAt is written: once a minute per key, not on every call. */
const LAST_USED_WRITE_MS = 60_000;

export type { ApiKeyView } from "./api-key-scopes";

export interface ResolvedApiKey {
  principal: Principal;
  key: { id: string; name: string; scope: ApiKeyScope; organizationId: string; userId: string };
}

/** The Principal behind a key, or null when the key (or its person, team or membership) is no longer valid. */
export async function principalFromApiKey(token: string): Promise<ResolvedApiKey | null> {
  const key = await db.apiKey.findUnique({
    where: { keyHash: hashApiKey(token) },
    select: { id: true, name: true, scope: true, organizationId: true, userId: true, revokedAt: true, expiresAt: true, lastUsedAt: true },
  });
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt.getTime() < Date.now())) return null;

  const [user, membership, licences] = await Promise.all([
    db.user.findUnique({ where: { id: key.userId }, select: { id: true, status: true } }),
    db.membership.findUnique({
      where: { userId_organizationId: { userId: key.userId, organizationId: key.organizationId } },
      select: { role: true, status: true, extraPermissions: true, organization: { select: { status: true } } },
    }),
    db.organizationModule.findMany({ where: { organizationId: key.organizationId, enabled: true }, select: { moduleKey: true } }),
  ]);
  if (!user || user.status !== "ACTIVE") return null;
  if (!membership || membership.status !== "ACTIVE" || membership.organization.status !== "ACTIVE") return null;
  if (!ORG_ROLES.has(membership.role)) return null;

  const scope: ApiKeyScope = key.scope === "READ" ? "READ" : "FULL";
  const extra = Array.isArray(membership.extraPermissions)
    ? (membership.extraPermissions as unknown[]).filter((p): p is Permission => typeof p === "string" && KNOWN_PERMISSIONS.has(p))
    : [];

  if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > LAST_USED_WRITE_MS) {
    // Best effort; a failed bookkeeping write must never fail the request.
    db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }

  return {
    principal: {
      userId: user.id,
      organizationId: key.organizationId,
      role: membership.role as Role,
      extraPermissions: extra,
      enabledModules: new Set(licences.map((l) => l.moduleKey)),
      // Never: a key cannot prove a second factor. Local and demo copies that run
      // without TOTP get the same answer, so the rule is the same everywhere.
      mfa: false,
      via: "api_key",
      ...(scope === "READ" ? { allowedPermissions: READ_PERMISSIONS } : {}),
    },
    key: { id: key.id, name: key.name, scope, organizationId: key.organizationId, userId: key.userId },
  };
}

const KEY_SELECT = {
  id: true,
  name: true,
  prefix: true,
  scope: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  revokedAt: true,
  user: { select: { id: true, name: true, email: true } },
} as const;

type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  scope: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  user: { id: string; name: string; email: string };
};

function view(k: KeyRow): ApiKeyView {
  return {
    id: k.id,
    name: k.name,
    hint: `${k.prefix}...`,
    scope: k.scope === "READ" ? "READ" : "FULL",
    owner: k.user,
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    expiresAt: k.expiresAt?.toISOString() ?? null,
    revokedAt: k.revokedAt?.toISOString() ?? null,
  };
}

/**
 * The keys this person may see: their own, or every key in the team for
 * someone who manages members. Revoked keys stay listed for 30 days so a
 * person can see what they turned off.
 */
export async function listApiKeys(principal: Principal, opts: { allInOrg: boolean }): Promise<ApiKeyView[]> {
  const organizationId = requireOrg(principal);
  const rows = await db.apiKey.findMany({
    where: {
      organizationId,
      ...(opts.allInOrg ? {} : { userId: principal.userId }),
      OR: [{ revokedAt: null }, { revokedAt: { gt: new Date(Date.now() - 30 * 86_400_000) } }],
    },
    orderBy: [{ revokedAt: "asc" }, { createdAt: "desc" }],
    select: KEY_SELECT,
    take: 200,
  });
  return rows.map(view);
}

/**
 * Mints a key for the signed-in person in their current team. The token is
 * returned once and never stored. Refused for a principal that is itself an API
 * key: keys do not beget keys.
 */
export async function createApiKey(
  principal: Principal,
  input: { name: string; scope: ApiKeyScope; expiresInDays?: number | null },
  request?: Request,
): Promise<{ key: ApiKeyView; token: string }> {
  const organizationId = requireOrg(principal);
  if (principal.via === "api_key") throw new ApiError(403, "FORBIDDEN", "An API key cannot create other API keys. Sign in to the console to make one.");
  if (!API_KEY_SCOPES.includes(input.scope)) throw new ApiError(422, "VALIDATION_FAILED", "Choose a scope.");

  const live = await db.apiKey.count({ where: { organizationId, userId: principal.userId, revokedAt: null } });
  if (live >= MAX_KEYS_PER_USER_PER_ORG) {
    throw new ApiError(409, "CONFLICT", `You already have ${MAX_KEYS_PER_USER_PER_ORG} active keys in this team. Revoke one you no longer use first.`);
  }

  const minted = mintApiKey();
  const row = await db.apiKey.create({
    data: {
      organizationId,
      userId: principal.userId,
      name: input.name,
      prefix: minted.hint,
      keyHash: minted.hash,
      scope: input.scope,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    },
    select: KEY_SELECT,
  });
  await audit({
    organizationId,
    userId: principal.userId,
    action: "API_KEY_CREATE",
    entity: "ApiKey",
    entityId: row.id,
    changes: { name: input.name, scope: input.scope, expiresAt: row.expiresAt?.toISOString() ?? null },
    request,
  });
  return { key: view(row), token: minted.token };
}

/** Turns a key off for good. People revoke their own; member managers may revoke anyone's in the team. */
export async function revokeApiKey(principal: Principal, id: string, opts: { allInOrg: boolean }, request?: Request): Promise<ApiKeyView> {
  const organizationId = requireOrg(principal);
  const key = await db.apiKey.findFirst({
    where: { id, organizationId, ...(opts.allInOrg ? {} : { userId: principal.userId }) },
    select: { id: true, revokedAt: true, name: true },
  });
  if (!key) throw new ApiError(404, "NOT_FOUND", "That key does not exist.");
  const row = await db.apiKey.update({
    where: { id: key.id },
    data: key.revokedAt ? {} : { revokedAt: new Date() },
    select: KEY_SELECT,
  });
  if (!key.revokedAt) {
    await audit({ organizationId, userId: principal.userId, action: "API_KEY_REVOKE", entity: "ApiKey", entityId: key.id, changes: { name: key.name }, request });
  }
  return view(row);
}

function requireOrg(principal: Principal): string {
  if (!principal.organizationId) throw new ApiError(403, "TENANT_REQUIRED", "Open one of your teams first.");
  return principal.organizationId;
}

/** Where the API and the MCP server live, for the console page and the guide. */
export function apiBaseUrl(): string {
  return env().APP_BASE_URL.replace(/\/$/, "");
}
