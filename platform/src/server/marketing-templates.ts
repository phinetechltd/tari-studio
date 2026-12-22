import "server-only";

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { safeHref } from "@/lib/markdown";
import type { Principal } from "@/lib/rbac";

import { removeStored, resolveKey, sniffImage } from "./storage";

/**
 * Platform admin -> Marketing -> Templates: editable email designs, and the pictures
 * uploaded for them (served publicly at /email-images/<id> so inboxes can load them).
 */

const urlOrPath = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || safeHref(v) !== null, "Use an https:// address or a picture uploaded here.");

export const templateInputSchema = z.object({
  name: z.string().trim().min(2, "Give the template a name.").max(80),
  subject: z.string().trim().min(3, "Write a subject line.").max(200),
  preheader: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => (v ? v : null)),
  heroImage: urlOrPath,
  body: z.string().trim().min(10, "Write the email.").max(50_000),
});
export type TemplateInput = z.infer<typeof templateInputSchema>;

const templateSelect = { id: true, name: true, subject: true, preheader: true, heroImage: true, body: true, createdAt: true, updatedAt: true } as const;

export async function listTemplates() {
  return db.marketingTemplate.findMany({ where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, select: templateSelect });
}

export async function getTemplate(id: string) {
  const t = await db.marketingTemplate.findFirst({ where: { id, archivedAt: null }, select: templateSelect });
  if (!t) throw new ApiError(404, "NOT_FOUND", "That template no longer exists.");
  return t;
}

export async function createTemplate(principal: Principal, input: TemplateInput, request?: Request) {
  const t = await db.marketingTemplate.create({ data: { ...input, createdById: principal.userId, updatedById: principal.userId }, select: templateSelect });
  await audit({ userId: principal.userId, action: "CREATE", entity: "MarketingTemplate", entityId: t.id, changes: { name: t.name }, request });
  return t;
}

export async function updateTemplate(principal: Principal, id: string, input: TemplateInput, request?: Request) {
  await getTemplate(id);
  const t = await db.marketingTemplate.update({ where: { id }, data: { ...input, updatedById: principal.userId }, select: templateSelect });
  await audit({ userId: principal.userId, action: "UPDATE", entity: "MarketingTemplate", entityId: id, changes: { name: t.name }, request });
  return t;
}

/** Archived, not deleted: campaigns keep their own copy anyway. */
export async function archiveTemplate(principal: Principal, id: string, request?: Request) {
  await getTemplate(id);
  await db.marketingTemplate.update({ where: { id }, data: { archivedAt: new Date(), updatedById: principal.userId } });
  await audit({ userId: principal.userId, action: "DELETE", entity: "MarketingTemplate", entityId: id, request });
  return { archived: true };
}

export async function duplicateTemplate(principal: Principal, id: string, request?: Request) {
  const t = await getTemplate(id);
  return createTemplate(principal, { name: `${t.name} (copy)`.slice(0, 80), subject: t.subject, preheader: t.preheader, heroImage: t.heroImage, body: t.body }, request);
}

// ── pictures ────────────────────────────────────────────────────────────

export const MAX_EMAIL_IMAGE_BYTES = 10 * 1024 * 1024;
/** Emails are 600 px wide; 1200 keeps them sharp on high-density phones and light to load. */
const MAX_WIDTH = 1200;

export const emailImageUrl = (id: string) => `/email-images/${id}`;

export async function listImages() {
  const rows = await db.marketingImage.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: { id: true, name: true, width: true, height: true, bytes: true, createdAt: true } });
  return rows.map((r) => ({ ...r, url: emailImageUrl(r.id) }));
}

/** Stores a picture for emails: resized to at most 1200 px wide and saved as JPEG (PNG when it has transparency). */
export async function uploadImage(principal: Principal, file: Blob & { name?: string }) {
  if (file.size === 0) throw new ApiError(400, "BAD_REQUEST", "That file is empty.");
  if (file.size > MAX_EMAIL_IMAGE_BYTES) throw new ApiError(413, "TOO_LARGE", "Pictures can be at most 10 MB.");
  const input = Buffer.from(await file.arrayBuffer());
  if (!sniffImage(new Uint8Array(input))) throw new ApiError(400, "BAD_REQUEST", "Upload a PNG, JPEG or WebP picture.");

  let image = sharp(input, { failOn: "error" }).rotate();
  const meta = await image.metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new ApiError(400, "BAD_REQUEST", "That picture could not be read. Save it again as PNG or JPEG.");
  if (meta.width > MAX_WIDTH) image = image.resize({ width: MAX_WIDTH, withoutEnlargement: true });
  const png = meta.hasAlpha === true;
  const out = png ? await image.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true }) : await image.jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });

  const id = randomBytes(12).toString("hex");
  const key = `marketing/${id}${png ? ".png" : ".jpg"}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(`${full}.part`, out.data);
  await rename(`${full}.part`, full);

  const row = await db.marketingImage.create({
    data: { id, name: (file.name ?? "picture").slice(0, 120), storageKey: key, mimeType: png ? "image/png" : "image/jpeg", bytes: out.data.length, width: out.info.width, height: out.info.height, createdById: principal.userId },
    select: { id: true, name: true, width: true, height: true, bytes: true, createdAt: true },
  });
  return { ...row, url: emailImageUrl(row.id) };
}

export async function deleteImage(id: string) {
  const row = await db.marketingImage.findUnique({ where: { id } });
  if (!row) return { deleted: false };
  await db.marketingImage.delete({ where: { id } });
  await removeStored(row.storageKey);
  return { deleted: true };
}

/** The picture's bytes for the public route, or null. */
export async function readImage(id: string): Promise<{ bytes: Buffer; mimeType: string } | null> {
  if (!/^[a-z0-9]{8,40}$/i.test(id)) return null;
  const row = await db.marketingImage.findUnique({ where: { id } });
  if (!row) return null;
  try {
    return { bytes: await readFile(resolveKey(row.storageKey)), mimeType: row.mimeType };
  } catch {
    return null;
  }
}
