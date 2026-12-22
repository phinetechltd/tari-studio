import "server-only";

import crypto from "node:crypto";

import { db } from "@/lib/db";
import { env } from "@/lib/env";

import { providerBalance } from "./ai-credits";

/**
 * Keeps the BytePlus ledger in step with the BytePlus account itself, through BytePlus's billing
 * OpenAPI (api.byteplus.com → billing, version 2022-01-01, host open.byteplusapi.com):
 *
 *   QueryBalanceAcct       the account's available, cash and frozen balance and any arrears
 *   ListResourcePackages   token packs ("resource packages"): what each held, what is left, expiry
 *
 * Those calls are signed with an IAM access key (HMAC-SHA256, the scheme BytePlus shares with
 * Volcengine), not the ModelArk API key: BYTEPLUS_ACCESS_KEY_ID and BYTEPLUS_SECRET_ACCESS_KEY,
 * ideally a user with read-only billing access. A sync writes one ADJUST row for the difference,
 * so the ledger's balance becomes the account's available balance, and keeps a snapshot
 * (balance, packs, when) for AI & credits. Without the keys nothing happens.
 */

const HOST = "open.byteplusapi.com";
const SERVICE = "billing";
const VERSION = "2022-01-01";
/** The region BytePlus's API Explorer signs billing calls for */
export const BILLING_REGION = "ap-southeast-1";
const SNAPSHOT_KEY = "bytePlusBilling";
const LEDGER = "BYTEPLUS" as const;

export interface BytePlusPack {
  id: string;
  name: string;
  product: string;
  total: number;
  available: number;
  unit: string;
  status: string;
  expiresAt: string | null;
}

export interface BytePlusBillingSnapshot {
  syncedAt: string;
  currency: string;
  /** What can be spent now: the ledger is brought to this */
  availableUsd: number;
  cashUsd: number;
  frozenUsd: number;
  arrearsUsd: number;
  creditLimitUsd: number;
  packs: BytePlusPack[];
  /** What the last sync moved the ledger by (+ more than recorded, − less) */
  adjustedUsd: number;
  error: string | null;
}

// ── signing ──────────────────────────────────────────────────────────────

const sha256 = (data: string) => crypto.createHash("sha256").update(data, "utf8").digest("hex");
const hmac = (key: crypto.BinaryLike, data: string) => crypto.createHmac("sha256", key).update(data, "utf8").digest();

/** RFC 3986 encoding, as the signer expects (spaces as %20, ~ left alone). */
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The headers for one signed BytePlus OpenAPI request. Exported for tests: the same inputs always
 * give the same signature.
 */
export function signRequest(opts: {
  accessKeyId: string;
  secretAccessKey: string;
  method: "GET" | "POST";
  query: Record<string, string>;
  body: string;
  now?: Date;
  region?: string;
  service?: string;
  host?: string;
}): Record<string, string> {
  const now = opts.now ?? new Date();
  const xDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const date = xDate.slice(0, 8);
  const region = opts.region ?? BILLING_REGION;
  const service = opts.service ?? SERVICE;
  const host = opts.host ?? HOST;
  const payloadHash = sha256(opts.body);
  const query = Object.keys(opts.query)
    .sort()
    .map((k) => `${enc(k)}=${enc(opts.query[k]!)}`)
    .join("&");
  const signedHeaders = "host;x-content-sha256;x-date";
  const canonical = [opts.method, "/", query, `host:${host}\nx-content-sha256:${payloadHash}\nx-date:${xDate}\n`, signedHeaders, payloadHash].join("\n");
  const scope = `${date}/${region}/${service}/request`;
  const toSign = ["HMAC-SHA256", xDate, scope, sha256(canonical)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(opts.secretAccessKey, date), region), service), "request");
  const signature = crypto.createHmac("sha256", kSigning).update(toSign, "utf8").digest("hex");
  return {
    Host: host,
    "X-Date": xDate,
    "X-Content-Sha256": payloadHash,
    Authorization: `HMAC-SHA256 Credential=${opts.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export class BillingApiError extends Error {}

async function call(action: string, method: "GET" | "POST", body: Record<string, unknown> | null): Promise<Record<string, unknown>> {
  const e = env();
  const accessKeyId = e.BYTEPLUS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = e.BYTEPLUS_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) throw new BillingApiError("BytePlus billing keys are not set.");
  const query = { Action: action, Version: VERSION };
  const payload = body ? JSON.stringify(body) : "";
  const headers = signRequest({ accessKeyId, secretAccessKey, method, query, body: payload });
  let res: Response;
  try {
    res = await fetch(`https://${HOST}/?${new URLSearchParams(query)}`, {
      method,
      headers: { ...headers, ...(body ? { "Content-Type": "application/json; charset=UTF-8" } : {}) },
      ...(body ? { body: payload } : {}),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch (err) {
    throw new BillingApiError(`BytePlus billing could not be reached (${(err as Error).message}).`);
  }
  const json = (await res.json().catch(() => null)) as { ResponseMetadata?: { Error?: { Code?: string; Message?: string } }; Result?: Record<string, unknown> } | null;
  const error = json?.ResponseMetadata?.Error;
  if (!res.ok || error) throw new BillingApiError(`BytePlus billing refused ${action}: ${error?.Code ?? res.status}${error?.Message ? ` (${error.Message.slice(0, 160)})` : ""}`);
  return json?.Result ?? {};
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** QueryBalanceAcct's result, as numbers. Exported for tests. */
export function readBalance(r: Record<string, unknown>) {
  return {
    currency: String(r.Currency ?? "USD"),
    availableUsd: num(r.AvailableBalance),
    cashUsd: num(r.CashBalance),
    frozenUsd: num(r.FreezeAmount),
    arrearsUsd: num(r.ArrearsBalance),
    creditLimitUsd: num(r.CreditLimit),
  };
}

/** ListResourcePackages' list, trimmed to what the admin needs. Exported for tests. */
export function readPacks(list: unknown): BytePlusPack[] {
  return (Array.isArray(list) ? list : []).map((p: Record<string, unknown>) => ({
    id: String(p.InstanceNo ?? ""),
    name: String(p.ConfigurationName ?? p.InstanceName ?? "Resource pack"),
    product: String(p.ProductName ?? p.Product ?? ""),
    total: num(p.TotalAmount),
    available: num(p.AvailableAmount),
    unit: String(p.Unit ?? p.SpecificationUnit ?? ""),
    status: String(p.Status ?? ""),
    expiresAt: typeof p.ExpiryTime === "string" ? p.ExpiryTime : null,
  }));
}

export async function bytePlusBillingConfigured(): Promise<boolean> {
  const e = env();
  return Boolean(e.BYTEPLUS_ACCESS_KEY_ID?.trim() && e.BYTEPLUS_SECRET_ACCESS_KEY?.trim());
}

/** The last sync, or null before the first. */
export async function bytePlusBillingSnapshot(): Promise<BytePlusBillingSnapshot | null> {
  const row = await db.platformSetting.findUnique({ where: { key: SNAPSHOT_KEY } });
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as BytePlusBillingSnapshot;
  } catch {
    return null;
  }
}

async function saveSnapshot(s: BytePlusBillingSnapshot): Promise<void> {
  await db.platformSetting.upsert({ where: { key: SNAPSHOT_KEY }, create: { key: SNAPSHOT_KEY, value: JSON.stringify(s) }, update: { value: JSON.stringify(s) } });
}

/**
 * Reads the BytePlus balance and token packs and brings the BytePlus ledger to the available
 * balance (one ADJUST row for the difference, when it is a cent or more). Returns the snapshot.
 */
export async function syncBytePlusBilling(now = new Date()): Promise<BytePlusBillingSnapshot> {
  const previous = await bytePlusBillingSnapshot();
  try {
    const balance = readBalance(await call("QueryBalanceAcct", "GET", null));
    let packs: BytePlusPack[] = [];
    try {
      packs = readPacks((await call("ListResourcePackages", "POST", { ResourceType: "Package", MaxResults: "20", NextToken: "" })).List);
    } catch {
      packs = previous?.packs ?? []; // packs are a detail; the balance is what keeps the ledger honest
    }
    const ledger = await providerBalance(LEDGER, now);
    const diff = Math.round((balance.availableUsd - ledger.credits) * 100) / 100;
    if (Math.abs(diff) >= 0.01) {
      await db.providerCreditLedger.create({
        data: {
          provider: LEDGER,
          kind: "ADJUST",
          milliCredits: Math.round(diff * 1000),
          usdMicros: Math.round(diff * 1_000_000),
          note: `Synced with the BytePlus account balance (US$${balance.availableUsd.toFixed(2)})`,
        },
      });
    }
    const snapshot: BytePlusBillingSnapshot = { syncedAt: now.toISOString(), ...balance, packs, adjustedUsd: diff, error: null };
    await saveSnapshot(snapshot);
    return snapshot;
  } catch (e) {
    const failed: BytePlusBillingSnapshot = {
      ...(previous ?? { currency: "USD", availableUsd: 0, cashUsd: 0, frozenUsd: 0, arrearsUsd: 0, creditLimitUsd: 0, packs: [], adjustedUsd: 0 }),
      syncedAt: previous?.syncedAt ?? now.toISOString(),
      error: (e as Error).message,
    };
    await saveSnapshot(failed);
    return failed;
  }
}

let lastSync = 0;

/** The worker's periodic sync: every 30 minutes, and only when the billing keys are set. */
export async function bytePlusBillingSweep(now = new Date()): Promise<BytePlusBillingSnapshot | null> {
  if (now.getTime() - lastSync < 30 * 60_000) return null;
  if (!(await bytePlusBillingConfigured())) return null;
  lastSync = now.getTime();
  return syncBytePlusBilling(now);
}
