import "server-only";

import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { OPERATOR_NAME, PRODUCT_NAME } from "@/lib/brand";
import { db } from "@/lib/db";
import { EMAIL_RE, parseContactSheets, type ContactRow, type ParsedImport } from "@/lib/marketing-import";
import type { Principal } from "@/lib/rbac";

import { contactsWorkbook, readSheets } from "./marketing-excel";

/**
 * Platform admin -> Marketing: the businesses the platform emails, their settings
 * (sending speed, the footer), and Excel import and export.
 */

export const newUnsubscribeToken = () => randomBytes(18).toString("base64url");

// ── settings ─────────────────────────────────────────────────────────────

const SETTINGS_KEY = "marketingEmail";

export const DEFAULT_FOOTER = `You are receiving this because your business email is listed publicly and we think ${PRODUCT_NAME} can help your marketing. ${PRODUCT_NAME} is run by ${OPERATOR_NAME}, Nairobi, Kenya. Reply to this email with any question.`;

export const marketingSettingsSchema = z.object({
  /** Emails per minute the worker sends (keep within what the SMTP provider allows) */
  perMinute: z.number().int().min(1).max(120),
  footer: z.string().trim().min(20, "Say who you are and why they get this email.").max(600),
});
export type MarketingSettings = z.infer<typeof marketingSettingsSchema>;

export const DEFAULT_SETTINGS: MarketingSettings = { perMinute: 20, footer: DEFAULT_FOOTER };

export async function marketingSettings(): Promise<MarketingSettings> {
  const row = await db.platformSetting.findUnique({ where: { key: SETTINGS_KEY } });
  if (!row?.value) return DEFAULT_SETTINGS;
  try {
    return marketingSettingsSchema.parse({ ...DEFAULT_SETTINGS, ...(JSON.parse(row.value) as object) });
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveMarketingSettings(principal: Principal, input: MarketingSettings, request?: Request): Promise<MarketingSettings> {
  const value = JSON.stringify(marketingSettingsSchema.parse(input));
  await db.platformSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value, updatedById: principal.userId }, update: { value, updatedById: principal.userId } });
  await audit({ userId: principal.userId, action: "UPDATE", entity: "MarketingSettings", entityId: SETTINGS_KEY, changes: input, request });
  return input;
}

// ── contacts ─────────────────────────────────────────────────────────────

export const CONTACT_STATUSES = ["ACTIVE", "UNSUBSCRIBED", "BOUNCED"] as const;

export const contactFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  tag: z.string().trim().max(60).optional(),
  status: z.enum([...CONTACT_STATUSES, "NO_EMAIL"]).optional(),
});
export type ContactFilter = z.infer<typeof contactFilterSchema>;

export function contactWhere(f: ContactFilter): Prisma.MarketingContactWhereInput {
  const and: Prisma.MarketingContactWhereInput[] = [];
  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { company: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { segment: { contains: q, mode: "insensitive" } },
        { address: { contains: q, mode: "insensitive" } },
        { website: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (f.category) and.push({ category: f.category === "(none)" ? null : f.category });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.status === "NO_EMAIL") and.push({ email: null });
  else if (f.status) and.push({ status: f.status });
  return and.length ? { AND: and } : {};
}

const contactSelect = {
  id: true,
  company: true,
  email: true,
  otherEmails: true,
  phone: true,
  category: true,
  segment: true,
  address: true,
  website: true,
  notes: true,
  tags: true,
  source: true,
  status: true,
  unsubscribedAt: true,
  lastEmailedAt: true,
  createdAt: true,
} satisfies Prisma.MarketingContactSelect;

export type ContactView = Prisma.MarketingContactGetPayload<{ select: typeof contactSelect }>;

export async function listContacts(f: ContactFilter, page = 1, pageSize = 50) {
  const where = contactWhere(f);
  const [items, total, categories, tagRows, counts] = await Promise.all([
    db.marketingContact.findMany({ where, orderBy: [{ company: "asc" }], skip: (page - 1) * pageSize, take: pageSize, select: contactSelect }),
    db.marketingContact.count({ where }),
    db.marketingContact.groupBy({ by: ["category"], _count: true, orderBy: { category: "asc" } }),
    db.$queryRaw<Array<{ tag: string; n: bigint }>>`SELECT unnest("tags") AS tag, COUNT(*) AS n FROM "MarketingContact" GROUP BY 1 ORDER BY 1`,
    contactCounts(),
  ]);
  return {
    items,
    total,
    page,
    pageSize,
    categories: categories.map((c) => ({ value: c.category ?? "(none)", count: c._count })),
    tags: tagRows.map((t) => ({ value: t.tag, count: Number(t.n) })),
    counts,
  };
}

export async function contactCounts() {
  const [all, emailable, unsubscribed, bounced, noEmail] = await Promise.all([
    db.marketingContact.count(),
    db.marketingContact.count({ where: { status: "ACTIVE", email: { not: null } } }),
    db.marketingContact.count({ where: { status: "UNSUBSCRIBED" } }),
    db.marketingContact.count({ where: { status: "BOUNCED" } }),
    db.marketingContact.count({ where: { email: null } }),
  ]);
  return { all, emailable, unsubscribed, bounced, noEmail };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const contactInputSchema = z.object({
  company: z.string().trim().min(1, "Enter the company name.").max(200),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || EMAIL_RE.test(v), "That email address does not look right."),
  phone: optionalText(120),
  category: optionalText(80),
  segment: optionalText(120),
  address: optionalText(300),
  website: optionalText(300),
  notes: optionalText(1000),
  tags: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
});
export type ContactInput = z.infer<typeof contactInputSchema>;

async function emailTaken(email: string | null, exceptId?: string) {
  if (!email) return;
  const other = await db.marketingContact.findUnique({ where: { email }, select: { id: true, company: true } });
  if (other && other.id !== exceptId) throw new ApiError(409, "EMAIL_TAKEN", `${email} already belongs to ${other.company}.`);
}

export async function createContact(principal: Principal, input: ContactInput, request?: Request) {
  await emailTaken(input.email);
  const c = await db.marketingContact.create({
    data: { ...input, tags: input.tags ?? [], source: "Added by hand", unsubscribeToken: newUnsubscribeToken() },
    select: contactSelect,
  });
  await audit({ userId: principal.userId, action: "CREATE", entity: "MarketingContact", entityId: c.id, changes: { company: c.company }, request });
  return c;
}

export async function updateContact(principal: Principal, id: string, input: Partial<ContactInput> & { status?: (typeof CONTACT_STATUSES)[number] }, request?: Request) {
  const current = await db.marketingContact.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!current) throw new ApiError(404, "NOT_FOUND", "That contact no longer exists.");
  if (input.email !== undefined) await emailTaken(input.email, id);
  // Someone who unsubscribed is only marked active again by an admin, on purpose.
  const statusChange = input.status && input.status !== current.status ? { status: input.status, unsubscribedAt: input.status === "UNSUBSCRIBED" ? new Date() : null } : {};
  const c = await db.marketingContact.update({ where: { id }, data: { ...input, ...statusChange }, select: contactSelect });
  await audit({ userId: principal.userId, action: "UPDATE", entity: "MarketingContact", entityId: id, changes: input, request });
  return c;
}

export async function deleteContacts(principal: Principal, ids: string[], request?: Request) {
  const { count } = await db.marketingContact.deleteMany({ where: { id: { in: ids } } });
  await audit({ userId: principal.userId, action: "DELETE", entity: "MarketingContact", entityId: ids.length === 1 ? ids[0] : null, changes: { count }, request });
  return { deleted: count };
}

// ── import and export ───────────────────────────────────────────────────

export interface ImportSummary {
  file: string;
  dryRun: boolean;
  sheets: ParsedImport["sheets"];
  skippedSheets: string[];
  problems: ParsedImport["problems"];
  duplicatesInFile: number;
  created: number;
  updated: number;
  unchanged: number;
  withoutEmail: number;
  /** Already unsubscribed or bounced here: details updated, never re-subscribed */
  suppressedKept: number;
}

const FIELDS = ["phone", "category", "segment", "address", "website", "notes"] as const;

/** What changes on an existing contact: non-empty values from the file win, nothing is cleared. */
function patchFor(existing: { company: string; otherEmails: string[]; tags: string[] } & Record<(typeof FIELDS)[number], string | null>, row: ContactRow) {
  const data: Prisma.MarketingContactUpdateInput = {};
  for (const f of FIELDS) if (row[f] && row[f] !== existing[f]) data[f] = row[f];
  const otherEmails = [...new Set([...existing.otherEmails, ...row.otherEmails])].slice(0, 5);
  if (otherEmails.length !== existing.otherEmails.length) data.otherEmails = otherEmails;
  const tags = [...new Set([...existing.tags, ...row.tags])].slice(0, 10);
  if (tags.length !== existing.tags.length) data.tags = tags;
  return data;
}

/**
 * Imports contacts from an uploaded workbook. With `dryRun` nothing is written and the
 * summary says what would happen. One contact per email; rows without an email match an
 * existing contact by company name. Unsubscribed and bounced contacts stay that way.
 */
export async function importContacts(principal: Principal, file: Blob & { name?: string }, opts: { dryRun: boolean; source?: string; request?: Request }): Promise<ImportSummary> {
  const parsed = parseContactSheets(await readSheets(file));
  const source = opts.source ?? file.name ?? "Spreadsheet import";
  const summary: ImportSummary = {
    file: file.name ?? "spreadsheet",
    dryRun: opts.dryRun,
    sheets: parsed.sheets,
    skippedSheets: parsed.skippedSheets,
    problems: parsed.problems.slice(0, 200),
    duplicatesInFile: parsed.duplicates,
    created: 0,
    updated: 0,
    unchanged: 0,
    withoutEmail: parsed.contacts.filter((c) => !c.email).length,
    suppressedKept: 0,
  };
  if (parsed.contacts.length === 0) return summary;

  const emails = parsed.contacts.map((c) => c.email).filter((e): e is string => Boolean(e));
  const names = parsed.contacts.filter((c) => !c.email).map((c) => c.company);
  const existing = await db.marketingContact.findMany({
    where: { OR: [{ email: { in: emails } }, ...(names.length ? [{ company: { in: names, mode: "insensitive" as const } }] : [])] },
  });
  const byEmail = new Map(existing.filter((e) => e.email).map((e) => [e.email!, e]));
  const byName = new Map(existing.map((e) => [e.company.toLowerCase(), e]));

  const creates: Prisma.MarketingContactCreateManyInput[] = [];
  const updates: Array<{ id: string; data: Prisma.MarketingContactUpdateInput }> = [];
  for (const row of parsed.contacts) {
    const match = row.email ? byEmail.get(row.email) : byName.get(row.company.toLowerCase());
    if (match) {
      if (match.status !== "ACTIVE") summary.suppressedKept++;
      const data = patchFor(match, row);
      if (Object.keys(data).length) {
        updates.push({ id: match.id, data });
        summary.updated++;
      } else summary.unchanged++;
      continue;
    }
    creates.push({
      company: row.company,
      email: row.email,
      otherEmails: row.otherEmails,
      phone: row.phone,
      category: row.category,
      segment: row.segment,
      address: row.address,
      website: row.website,
      notes: row.notes,
      tags: row.tags,
      source: source.slice(0, 200),
      status: row.suppressed ?? "ACTIVE",
      unsubscribedAt: row.suppressed === "UNSUBSCRIBED" ? new Date() : null,
      unsubscribeToken: newUnsubscribeToken(),
    });
    summary.created++;
  }

  if (!opts.dryRun) {
    await db.$transaction(
      async (tx) => {
        if (creates.length) await tx.marketingContact.createMany({ data: creates, skipDuplicates: true });
        for (const u of updates) await tx.marketingContact.update({ where: { id: u.id }, data: u.data });
      },
      { timeout: 60_000 },
    );
    await audit({ userId: principal.userId, action: "MARKETING_IMPORT", entity: "MarketingContact", changes: { file: summary.file, created: summary.created, updated: summary.updated, unchanged: summary.unchanged }, request: opts.request });
  }
  return summary;
}

export async function exportContacts(principal: Principal, f: ContactFilter, request?: Request): Promise<{ buffer: Buffer; count: number }> {
  const rows = await db.marketingContact.findMany({ where: contactWhere(f), orderBy: { company: "asc" }, take: 50_000 });
  await audit({ userId: principal.userId, action: "MARKETING_EXPORT", entity: "MarketingContact", changes: { filter: f, count: rows.length }, request });
  return { buffer: await contactsWorkbook(rows), count: rows.length };
}
