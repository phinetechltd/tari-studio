import "server-only";

import crypto from "node:crypto";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "@/lib/env";

import { resolveKey } from "./storage";

/**
 * Short-lived public links to files a generation service must fetch itself (BytePlus reads
 * reference clips and audio from a URL; it takes no upload). The file is stored once by its
 * hash under provider-files/, and the link is signed with AUTH_SECRET and expires, so a link
 * is useless to anyone else after a few hours and cannot name any other stored file.
 */

const LINK_TTL_MS = 6 * 60 * 60_000;
const NAME = /^[a-f0-9]{64}\.(mp4|wav|mp3|m4a|png|jpg|webp)$/;

const EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function sign(name: string, expires: number): string {
  return crypto.createHmac("sha256", env().AUTH_SECRET).update(`provider-file:${name}:${expires}`).digest("base64url");
}

/** True when the app's address can be reached from the internet (not localhost or a private host). */
export function hasPublicBaseUrl(base = env().APP_BASE_URL): boolean {
  try {
    const host = new URL(base).hostname;
    return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/.test(host) && !host.endsWith(".local");
  } catch {
    return false;
  }
}

/** Stores the bytes (once) and returns a signed link that works for a few hours. */
export async function providerLink(bytes: Uint8Array, mimeType: string, now = Date.now()): Promise<string> {
  const ext = EXT[mimeType];
  if (!ext) throw new Error(`Files of type ${mimeType} cannot be shared with the generation service.`);
  const name = `${crypto.createHash("sha256").update(bytes).digest("hex")}.${ext}`;
  const full = resolveKey(`provider-files/${name}`);
  try {
    await access(full);
  } catch {
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes);
  }
  const expires = now + LINK_TTL_MS;
  return `${env().APP_BASE_URL.replace(/\/+$/, "")}/api/provider-files/${name}?e=${expires}&s=${sign(name, expires)}`;
}

/** The storage key a link names, when its signature holds and it has not expired; otherwise null. */
export function verifyProviderLink(name: string, expires: string | null, signature: string | null, now = Date.now()): string | null {
  if (!NAME.test(name) || !expires || !signature) return null;
  const at = Number(expires);
  if (!Number.isFinite(at) || at < now || at > now + LINK_TTL_MS + 60_000) return null;
  const want = Buffer.from(sign(name, at));
  const got = Buffer.from(signature);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  return `provider-files/${name}`;
}
