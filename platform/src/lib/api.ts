import "server-only";

import { NextResponse } from "next/server";
import { ZodError, type z, type ZodIssue, type ZodTypeAny } from "zod";

import { bearerApiKey } from "./api-key-format";
import { principalFromApiKey } from "./api-keys";
import { accountFromClaims, getPrincipal, readSessionClaims, type AccountSession } from "./auth";
import { LimitReachedError } from "./limits";
import { hit } from "./ratelimit";
import { MODULE_CATALOG, type ModuleKey } from "./modules";
import { refreshPlatformConfig } from "./platform-config";
import {
  can,
  denialReason,
  moduleNameFor,
  type Permission,
  type Principal,
} from "./rbac";

/**
 * Shared plumbing for API route handlers.
 *
 * Every endpoint funnels through `handler()`, which resolves the principal,
 * checks the permission (role AND module licence AND multi-factor where the
 * permission demands it), and turns thrown errors into one response envelope.
 */

export interface ApiSuccess<T> {
  ok: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiFailure {
  ok: false;
  error: { code: string; message: string; details?: unknown };
}

export function ok<T>(data: T, meta?: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data, ...(meta ? { meta } : {}) } satisfies ApiSuccess<T>, init);
}

export function fail(status: number, code: string, message: string, details?: unknown, init?: ResponseInit) {
  return NextResponse.json(
    { ok: false, error: { code, message, ...(details ? { details } : {}) } } satisfies ApiFailure,
    { status, ...init },
  );
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const badRequest = (m: string, d?: unknown) => new ApiError(400, "BAD_REQUEST", m, d);
export const notFound = (m = "Not found") => new ApiError(404, "NOT_FOUND", m);
export const conflict = (m: string) => new ApiError(409, "CONFLICT", m);
export const forbidden = (m = "Forbidden") => new ApiError(403, "FORBIDDEN", m);

export interface HandlerContext<P = Record<string, string>> {
  principal: Principal;
  request: Request;
  params: P;
  searchParams: URLSearchParams;
  /** Set only on `account: true` routes */
  account?: AccountSession;
  /** Set when the caller authenticated with an API key (src/lib/api-keys.ts) */
  apiKey?: { id: string; name: string; scope: "FULL" | "READ" };
}

/** Requests one API key may make a minute. Generous for a tool, far below what would trouble the server. */
export const API_KEY_RATE = { limit: 300, windowSec: 60 };

export interface HandlerOptions {
  /** Permission required to reach the handler (role AND licence AND MFA). */
  permission?: Permission;
  /**
   * Any signed-in principal may call this (sign-out, switch organisation, the
   * caller's own security settings). Stated explicitly rather than implied by
   * omission, so `scripts/check-permissions.mjs` can insist every route says
   * *something* about who may reach it.
   */
  authOnly?: boolean;
  /** Extra module requirement beyond the permission's own module. */
  module?: ModuleKey;
  /** Allow a principal with no organisation (platform mode). Default false. */
  allowPlatform?: boolean;
  /**
   * Any signed-in, verified person, even one who is not in a team yet (create a
   * team, list teams, switch teams, their own password and phone). The handler
   * gets `account`, not a principal, so it cannot act inside a team by accident.
   */
  account?: boolean;
  /** Skip auth entirely — only for sign-in, health and public redirects. */
  public?: boolean;
}

type RouteArgs<P> = { params: Promise<P> };

/**
 * State-changing requests must come from this site. SameSite=Lax already stops
 * the browser sending the cookie on a cross-site POST; this rejects an explicit
 * foreign Origin as well, so the defence does not rest on one mechanism.
 */
export function isSameOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser client or same-origin navigation without the header
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return host !== null && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function handler<P extends Record<string, string> = Record<string, string>, R = unknown>(
  options: HandlerOptions,
  fn: (ctx: HandlerContext<P>) => Promise<R | NextResponse>,
) {
  return async (request: Request, args: RouteArgs<P>): Promise<NextResponse> => {
    try {
      // Provider settings saved in the console (throttled; see platform-config.ts).
      await refreshPlatformConfig();
      const params = ((await args?.params) ?? {}) as P;
      const searchParams = new URL(request.url).searchParams;

      // A program or an AI tool calling with an API key. No cookie is involved, so
      // the cross-site check below does not apply; the key itself is the proof.
      const bearer = bearerApiKey(request.headers);
      let keyed: Awaited<ReturnType<typeof principalFromApiKey>> = null;
      if (bearer) {
        keyed = await principalFromApiKey(bearer);
        if (!keyed) {
          return fail(401, "INVALID_API_KEY", "This API key is not valid, has been revoked, or has expired. Make a new one under Settings, API & AI access.", undefined, {
            headers: { "WWW-Authenticate": 'Bearer realm="api", error="invalid_token"' },
          });
        }
        const rate = await hit(`apikey:${keyed.key.id}`, API_KEY_RATE);
        if (!rate.allowed) {
          return fail(429, "RATE_LIMITED", `Too many requests with this API key. Try again in ${rate.retryAfterSec} seconds.`, { retryAfterSec: rate.retryAfterSec }, {
            headers: { "Retry-After": String(rate.retryAfterSec) },
          });
        }
      } else if (!isSameOrigin(request)) {
        return fail(403, "CROSS_ORIGIN", "This request came from another website, so it was blocked. Refresh the page and try again.");
      }
      const apiKey = keyed ? { id: keyed.key.id, name: keyed.key.name, scope: keyed.key.scope } : undefined;

      if (options.public) {
        // A public route that is called with a valid key still learns who the
        // key is (the MCP endpoint does its own per-tool permission checks).
        const result = await fn({
          principal: (keyed?.principal ?? undefined) as unknown as Principal,
          request,
          params,
          searchParams,
          apiKey,
        });
        return result instanceof NextResponse ? result : ok(result);
      }

      if (options.account) {
        if (keyed) return fail(403, "FORBIDDEN", "This is a personal account action. It is not available to API keys; sign in to the console instead.");
        const claims = await readSessionClaims();
        const account = claims ? await accountFromClaims(claims) : null;
        if (!account) return fail(401, "UNAUTHENTICATED", "Sign in to continue.");
        const result = await fn({ principal: undefined as unknown as Principal, request, params, searchParams, account });
        return result instanceof NextResponse ? result : ok(result);
      }

      const principal = keyed ? keyed.principal : await getPrincipal();
      if (!principal) return fail(401, "UNAUTHENTICATED", "Sign in to continue.");

      if (!principal.organizationId && !options.allowPlatform) {
        return fail(403, "TENANT_REQUIRED", "Open one of your teams first, then try again.");
      }

      if (options.permission) {
        const reason = denialReason(principal, options.permission);
        if (reason === "module") {
          const name = moduleNameFor(options.permission);
          return fail(402, "MODULE_NOT_LICENSED", `${name ?? "This module"} is not part of your subscription.`, {
            module: name,
          });
        }
        if (reason === "mfa") {
          if (principal.via === "api_key") {
            return fail(403, "MFA_REQUIRED", "This action needs a signed-in person with two-factor sign-in. API keys and AI tools cannot do it.", {
              permission: options.permission,
            });
          }
          return fail(403, "MFA_REQUIRED", "For your security, turn on two-factor sign-in (Security in the menu) to do this.", {
            permission: options.permission,
          });
        }
        if (reason === "scope") {
          return fail(403, "READ_ONLY_KEY", "This API key is read-only. Make a key with read and write access to do this.", {
            permission: options.permission,
          });
        }
        if (reason === "role" || !can(principal, options.permission)) {
          return fail(403, "FORBIDDEN", "Your role in this team does not allow this. Ask a team owner if you need it.", {
            permission: options.permission,
          });
        }
      }

      if (options.module && principal.role !== "SUPER_ADMIN" && !principal.enabledModules.has(options.module)) {
        return fail(402, "MODULE_NOT_LICENSED", `${MODULE_CATALOG[options.module].name} is not part of your subscription.`, {
          module: MODULE_CATALOG[options.module].name,
        });
      }

      const result = await fn({ principal, request, params, searchParams, apiKey });
      return result instanceof NextResponse ? result : ok(result);
    } catch (error) {
      return normaliseError(error);
    }
  };
}

function normaliseError(error: unknown): NextResponse {
  if (error instanceof ApiError) return fail(error.status, error.code, error.message, error.details);

  if (error instanceof LimitReachedError) {
    return fail(402, "LIMIT_REACHED", error.message, { limit: error.limit, max: error.max, used: error.used });
  }

  if (error instanceof ZodError) {
    const issues = error.issues.map((i) => ({ path: i.path.join("."), message: friendlyIssue(i) }));
    const first = issues[0];
    return fail(422, "VALIDATION_FAILED", first ? `${first.path ? `${fieldLabel(first.path)}: ` : ""}${first.message}` : "Some of the details are not right. Check the form and try again.", { issues });
  }

  // Provider errors are matched by name so this file does not import server modules.
  const name = error instanceof Error ? error.name : "";
  if (name === "AiNotConfiguredError" || name === "StandInProviderError") {
    // The technical reason (which key is missing) is for the server log, not the person.
    console.error("[api] provider not configured:", (error as Error).message);
    return fail(503, "PROVIDER_NOT_CONFIGURED", "This feature is not switched on yet. Please try again later, or contact support.");
  }
  if (name === "AiUnavailableError") {
    // The safe message was built at the throw site; the real reason and the
    // provider/model detail are in the server log under the same requestId.
    const requestId = (error as { requestId?: string }).requestId;
    return fail(503, "AI_UNAVAILABLE", (error as Error).message, requestId ? { requestId } : undefined);
  }
  if (name === "AiRefusedError") return fail(422, "AI_REFUSED", (error as Error).message);

  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("module is not licensed")) {
    return fail(402, "MODULE_NOT_LICENSED", "AI generation is not part of your subscription.");
  }
  if (message.includes("Unique constraint failed")) {
    return fail(409, "CONFLICT", "That already exists. Use a different name or value.");
  }
  if (message.includes("Foreign key constraint")) {
    return fail(400, "BAD_REFERENCE", "Something this refers to no longer exists. Refresh the page and try again.");
  }

  // A short reference ties what the person sees to the full error in the server log.
  const reference = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error(`[api] unhandled (ref ${reference})`, error);
  return fail(500, "INTERNAL_ERROR", `Something went wrong on our side. Please try again in a moment. If it keeps happening, contact support and quote ${reference}.`, { reference });
}

/** "seoKeywords.2" -> "Seo keywords"; the field a person recognises. */
function fieldLabel(path: string): string {
  const last = path.split(".").filter((p) => !/^\d+$/.test(p)).pop() ?? path;
  const words = last.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * zod's own wording ("String must contain at least 3 character(s)", "Expected string, received
 * null") is for developers. Schemas that set their own message keep it; the defaults are reworded.
 */
function friendlyIssue(issue: ZodIssue): string {
  const custom = !/^(Required|Expected |Invalid( input| enum value| email| url| date| type)?|String must|Number must|Array must|Too small|Too big|Unrecognized key)/.test(issue.message);
  if (custom) return issue.message;
  switch (issue.code) {
    case "invalid_type":
      return issue.received === "undefined" || issue.received === "null" ? "This is required." : "This value is not in the right format.";
    case "too_small":
      if (issue.type === "string") return Number(issue.minimum) <= 1 ? "This is required." : `Use at least ${issue.minimum} characters.`;
      if (issue.type === "array") return Number(issue.minimum) <= 1 ? "Choose at least one." : `Choose at least ${issue.minimum}.`;
      return `Use a number of at least ${issue.minimum}.`;
    case "too_big":
      if (issue.type === "string") return `Keep this under ${Number(issue.maximum) + 1} characters.`;
      if (issue.type === "array") return `Choose at most ${issue.maximum}.`;
      return `Use a number of at most ${issue.maximum}.`;
    case "invalid_enum_value":
      return "Choose one of the options.";
    case "invalid_string":
      if (issue.validation === "email") return "Enter a valid email address.";
      if (issue.validation === "url") return "Enter a full link, starting with https://.";
      return "This value is not in the right format.";
    case "unrecognized_keys":
      return "The request had fields we do not accept. Refresh the page and try again.";
    default:
      return "This value is not right. Check it and try again.";
  }
}

// ── request parsing ────────────────────────────────────────────────────

/** Parses and validates a JSON body. Typed by the schema's *output*, so transforms and defaults are honoured. */
export async function parseBody<S extends ZodTypeAny>(request: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw badRequest("We could not read that request. Refresh the page and try again.");
  }
  return schema.parse(raw);
}

export function parseQuery<S extends ZodTypeAny>(searchParams: URLSearchParams, schema: S): z.output<S> {
  return schema.parse(Object.fromEntries(searchParams.entries()));
}

export interface Page {
  take: number;
  skip: number;
  page: number;
}

export function pagination(searchParams: URLSearchParams, defaultTake = 50): Page {
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  const take = Math.min(200, Math.max(1, Number(searchParams.get("limit") ?? defaultTake) || defaultTake));
  return { take, skip: (page - 1) * take, page };
}

export function paginationMeta(page: Page, total: number) {
  return { page: page.page, limit: page.take, total, pages: Math.max(1, Math.ceil(total / page.take)) };
}
