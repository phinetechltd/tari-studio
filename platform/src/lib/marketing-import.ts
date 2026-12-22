/**
 * Reading business contacts from a spreadsheet (Platform admin -> Marketing -> Import).
 * Pure: the server reads the workbook into plain rows (src/server/marketing-excel.ts)
 * and this decides what each row means.
 *
 * Every sheet with a company column is read; headers are matched loosely ("Company",
 * "Business", "Body"; "Email" or "Emails"; "Website / source"…). A cell with several
 * addresses keeps the first valid one as the address campaigns use and the rest as
 * other addresses. Rows without an email are kept (to be filled in later); rows
 * without a company name are skipped.
 */

export const CONTACT_FIELDS = ["company", "email", "phone", "category", "segment", "address", "website", "notes"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

/** Header words for each field, compared after lower-casing and dropping punctuation. */
const HEADERS: Record<ContactField, string[]> = {
  company: ["company", "company name", "business", "business name", "organisation", "organization", "body", "name"],
  email: ["email", "emails", "email address", "e mail", "mail"],
  phone: ["phone", "phones", "telephone", "tel", "mobile", "phone number"],
  category: ["category", "industry", "sector"],
  segment: ["segment", "role", "type", "sub category", "subcategory"],
  address: ["address", "address notes", "location", "physical address"],
  website: ["website", "website source", "web", "url", "site"],
  notes: ["notes", "note", "status", "comments", "comment"],
};

export interface SheetRows {
  name: string;
  rows: unknown[][];
}

export interface ContactRow {
  company: string;
  email: string | null;
  otherEmails: string[];
  phone: string | null;
  category: string | null;
  segment: string | null;
  address: string | null;
  website: string | null;
  notes: string | null;
  tags: string[];
  /** "Unsubscribed" or "Bounced" in a Status column (an exported list coming back): kept for new contacts, never undone for existing ones */
  suppressed: "UNSUBSCRIBED" | "BOUNCED" | null;
}

export interface ParsedImport {
  contacts: ContactRow[];
  /** Sheets read, with how many rows each gave */
  sheets: Array<{ name: string; rows: number }>;
  /** Sheets skipped because no column looks like a company name */
  skippedSheets: string[];
  /** Rows dropped, with why (shown before the import is confirmed) */
  problems: Array<{ sheet: string; row: number; reason: string }>;
  /** Rows merged into an earlier row with the same email (or the same name, with no email) */
  duplicates: number;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[a-z]{2,}$/i;

/** Every address in a cell ("a@x.co.ke; b@x.co.ke", "Email: a@x.com"), lower-cased, valid ones only. */
export function splitEmails(value: unknown): string[] {
  const text = cellText(value);
  if (!text) return [];
  const found = text
    .split(/[\s;,/]+/)
    .map((p) => p.replace(/^mailto:/i, "").replace(/^[<("'[]+|[>)"'\].]+$/g, "").toLowerCase())
    .filter((p) => EMAIL_RE.test(p));
  return [...new Set(found)];
}

/** The text in a cell, whatever the spreadsheet stored (rich text, hyperlinks, numbers). */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    const v = value as { text?: unknown; richText?: Array<{ text?: string }>; result?: unknown; hyperlink?: string };
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text ?? "").join("").trim();
    if (v.text !== undefined) return cellText(v.text);
    if (v.result !== undefined) return cellText(v.result);
    if (typeof v.hyperlink === "string") return v.hyperlink.replace(/^mailto:/i, "").trim();
  }
  return "";
}

/** Which column holds which field, from a header row; null when there is no company column. */
export function mapHeaders(header: unknown[]): Partial<Record<ContactField, number>> | null {
  const cols: Partial<Record<ContactField, number>> = {};
  const labels = header.map((h) => norm(cellText(h)));
  const free = (i: number) => i >= 0 && !Object.values(cols).includes(i);
  for (const field of CONTACT_FIELDS) {
    // The earliest word in the list wins ("Website" over "Site"), then a header that
    // starts with one of the words ("Email (primary)").
    let idx = -1;
    for (const w of HEADERS[field]) {
      const i = labels.indexOf(w);
      if (free(i)) {
        idx = i;
        break;
      }
    }
    if (idx < 0) idx = labels.findIndex((l, i) => free(i) && HEADERS[field].some((w) => l.startsWith(`${w} `)));
    if (idx >= 0) cols[field] = idx;
  }
  return cols.company === undefined ? null : cols;
}

/** Sheet names that say nothing about the contacts on them (not kept as tags). */
const GENERIC_SHEET = /^(sheet ?\d*|contacts|master|data|export|list|leads)$/i;

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);
const orNull = (s: string, max = 300) => (s ? clip(s, max) : null);

interface Extra {
  otherEmails?: number;
  tags?: number;
  status?: number;
  /** Where the lead was found ("Found via", "Source"): kept as the website when that is blank */
  source?: number;
}

/** Finds the header row (the first of the top ten rows with a company column). */
function headerRow(rows: unknown[][]): { at: number; cols: Partial<Record<ContactField, number>>; extra: Extra } | null {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cols = mapHeaders(rows[i] ?? []);
    if (!cols) continue;
    // Columns an exported list carries back in.
    const labels = (rows[i] ?? []).map((h) => norm(cellText(h)));
    const at = (name: string) => (labels.indexOf(name) >= 0 ? labels.indexOf(name) : undefined);
    const source = at("found via") ?? at("source");
    return { at: i, cols, extra: { otherEmails: at("other emails"), tags: at("tags"), status: at("status"), source: source === cols.website ? undefined : source } };
  }
  return null;
}

/** Turns a workbook's sheets into contacts, merging duplicates. */
export function parseContactSheets(sheets: SheetRows[], maxRows = 20_000): ParsedImport {
  const out: ParsedImport = { contacts: [], sheets: [], skippedSheets: [], problems: [], duplicates: 0 };
  const byEmail = new Map<string, ContactRow>();
  const byName = new Map<string, ContactRow>();

  for (const sheet of sheets) {
    const found = headerRow(sheet.rows);
    if (!found) {
      out.skippedSheets.push(sheet.name);
      continue;
    }
    const { at, cols, extra } = found;
    let used = 0;
    for (let r = at + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] ?? [];
      const get = (f: ContactField) => (cols[f] === undefined ? "" : cellText(row[cols[f]!]));
      if (row.every((c) => !cellText(c))) continue;
      if (out.contacts.length >= maxRows) {
        out.problems.push({ sheet: sheet.name, row: r + 1, reason: `Only the first ${maxRows.toLocaleString("en-KE")} contacts are read in one import.` });
        break;
      }
      const company = get("company");
      if (!company) {
        out.problems.push({ sheet: sheet.name, row: r + 1, reason: "No company name" });
        continue;
      }
      const rawEmail = get("email");
      const emails = splitEmails(rawEmail);
      if (rawEmail && emails.length === 0) out.problems.push({ sheet: sheet.name, row: r + 1, reason: `"${clip(rawEmail, 60)}" is not an email address; kept without one` });
      const more = extra.otherEmails === undefined ? [] : splitEmails(row[extra.otherEmails]);
      const status = extra.status === undefined ? "" : norm(cellText(row[extra.status]));
      const fileTags = extra.tags === undefined ? [] : cellText(row[extra.tags]).split(/[;,]/).map((t) => clip(t.trim(), 60)).filter(Boolean);
      const contact: ContactRow = {
        company: clip(company, 200),
        email: emails[0] ?? null,
        otherEmails: [...new Set([...emails.slice(1), ...more])].filter((e) => e !== emails[0]).slice(0, 5),
        phone: orNull(get("phone"), 120),
        category: orNull(get("category"), 80),
        segment: orNull(get("segment"), 120),
        address: orNull(get("address")),
        website: orNull(get("website") || (extra.source === undefined ? "" : cellText(row[extra.source])), 300),
        notes: orNull(get("notes"), 1000),
        tags: [...new Set([...(GENERIC_SHEET.test(sheet.name.trim()) ? [] : [clip(sheet.name.trim(), 60)]), ...fileTags])].filter(Boolean).slice(0, 10),
        suppressed: status === "unsubscribed" ? "UNSUBSCRIBED" : status === "bounced" ? "BOUNCED" : null,
      };

      const earlier = contact.email ? byEmail.get(contact.email) : byName.get(norm(contact.company));
      if (earlier) {
        // Keep the first row; fill its blanks from this one.
        for (const f of ["phone", "category", "segment", "address", "website", "notes"] as const) earlier[f] ??= contact[f];
        earlier.otherEmails = [...new Set([...earlier.otherEmails, ...contact.otherEmails])].filter((e) => e !== earlier.email).slice(0, 5);
        earlier.tags = [...new Set([...earlier.tags, ...contact.tags])].slice(0, 10);
        earlier.suppressed ??= contact.suppressed;
        out.duplicates++;
        continue;
      }
      if (contact.email) byEmail.set(contact.email, contact);
      else byName.set(norm(contact.company), contact);
      out.contacts.push(contact);
      used++;
    }
    out.sheets.push({ name: sheet.name, rows: used });
  }
  return out;
}

/** The columns of the import template and the export, in order. */
export const SHEET_COLUMNS: Array<{ field: ContactField | "otherEmails" | "status" | "tags" | "lastEmailedAt"; header: string; width: number }> = [
  { field: "company", header: "Company", width: 34 },
  { field: "email", header: "Email", width: 34 },
  { field: "otherEmails", header: "Other emails", width: 30 },
  { field: "phone", header: "Phone", width: 22 },
  { field: "category", header: "Category", width: 20 },
  { field: "segment", header: "Segment", width: 24 },
  { field: "address", header: "Address", width: 34 },
  { field: "website", header: "Website", width: 28 },
  { field: "notes", header: "Notes", width: 40 },
  { field: "tags", header: "Tags", width: 20 },
  { field: "status", header: "Status", width: 14 },
  { field: "lastEmailedAt", header: "Last emailed", width: 18 },
];
