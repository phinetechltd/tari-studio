import { createHash, randomBytes } from "node:crypto";

/**
 * The shape of an API key, shared by the server (which mints and checks them)
 * and the tests. No database here: this file is pure.
 *
 *   tsk_<40 characters of base64url>
 *
 * `tsk_` makes a key recognisable in a log or a secret scanner. The 30 random
 * bytes behind the 40 characters are 240 bits: unguessable, so the server keeps
 * only the SHA-256 of the key and compares hashes.
 */

export const API_KEY_PREFIX = "tsk_";
const RANDOM_BYTES = 30;
export const API_KEY_LENGTH = API_KEY_PREFIX.length + 40;

/** How much of a key is shown in the list: enough to tell keys apart, not enough to use. */
export const API_KEY_HINT_LENGTH = API_KEY_PREFIX.length + 8;

export { API_KEY_SCOPE_LABELS, API_KEY_SCOPES, type ApiKeyScope } from "./api-key-scopes";

export function mintApiKey(): { token: string; hash: string; hint: string } {
  const token = API_KEY_PREFIX + randomBytes(RANDOM_BYTES).toString("base64url");
  return { token, hash: hashApiKey(token), hint: token.slice(0, API_KEY_HINT_LENGTH) };
}

export function hashApiKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Whether a string even looks like one of our keys, before a database lookup is spent on it. */
export function looksLikeApiKey(token: string): boolean {
  return token.length === API_KEY_LENGTH && token.startsWith(API_KEY_PREFIX) && /^[A-Za-z0-9_-]+$/.test(token.slice(API_KEY_PREFIX.length));
}

/** The `Authorization: Bearer <key>` header, when it carries one of our keys. */
export function bearerApiKey(headers: Headers): string | null {
  const auth = headers.get("authorization");
  if (!auth) return null;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(auth);
  if (!m) return null;
  return looksLikeApiKey(m[1]!) ? m[1]! : null;
}

/** Read-only scope: a permission counts as a read when it only reads, lists or reports. */
export function isReadPermission(permission: string): boolean {
  return /:(read|usage|use)$/.test(permission) && permission !== "assistant:use";
}
