import "server-only";

import ExcelJS from "exceljs";

import { PRODUCT_NAME } from "@/lib/brand";
import { MERGE_FIELDS } from "@/lib/marketing-email";
import { SHEET_COLUMNS, type SheetRows } from "@/lib/marketing-import";

/**
 * Spreadsheets for Platform admin -> Marketing: reading an uploaded .xlsx or .csv into
 * plain rows, writing the contact export, and the blank import template.
 */

export const MAX_SHEET_BYTES = 8 * 1024 * 1024;

export class SheetError extends Error {}

const BRAND = { dark: "FF0F0805", gold: "FFF5A623", cream: "FFFDF3DC" };

/** Reads every sheet of a workbook (or the one table of a CSV) as rows of cell values. */
export async function readSheets(file: Blob & { name?: string }): Promise<SheetRows[]> {
  if (file.size === 0) throw new SheetError("That file is empty.");
  if (file.size > MAX_SHEET_BYTES) throw new SheetError(`Spreadsheets can be at most ${MAX_SHEET_BYTES / 1024 / 1024} MB.`);
  const bytes = Buffer.from(await file.arrayBuffer());
  const name = (file.name ?? "").toLowerCase();

  if (name.endsWith(".csv") || (!isZip(bytes) && looksLikeText(bytes))) {
    return [{ name: "CSV", rows: parseCsv(stripBom(bytes.toString("utf8"))) }];
  }
  if (!isZip(bytes)) throw new SheetError("Upload an Excel workbook (.xlsx) or a CSV file. Older .xls files: open them in Excel and save as .xlsx.");

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
  } catch {
    throw new SheetError("That workbook could not be read. Open it in Excel and save it again as .xlsx.");
  }
  return wb.worksheets.map((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = (row.values as unknown[]).slice(1); // ExcelJS rows are 1-based
      rows.push(values);
    });
    return { name: ws.name, rows };
  });
}

/** A UTF-8 byte-order mark (Excel adds one to CSV files) is not part of the first header. */
const stripBom = (t: string) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);
const isZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
const looksLikeText = (b: Buffer) => !b.subarray(0, 512).includes(0);

/** A small CSV reader: commas or semicolons, quoted fields, doubled quotes. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

function styleHeader(ws: ExcelJS.Worksheet) {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND.dark } };
  header.alignment = { vertical: "middle" };
  header.height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export interface ExportContact {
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
  status: string;
  lastEmailedAt: Date | null;
}

const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", UNSUBSCRIBED: "Unsubscribed", BOUNCED: "Bounced" };

/** The contact list as a workbook; it imports back as it is (status and tags included). */
export async function contactsWorkbook(contacts: ExportContact[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = PRODUCT_NAME;
  const ws = wb.addWorksheet("Contacts");
  ws.columns = SHEET_COLUMNS.map((c) => ({ header: c.header, key: c.field, width: c.width }));
  for (const c of contacts) {
    ws.addRow({
      ...c,
      otherEmails: c.otherEmails.join("; "),
      tags: c.tags.join("; "),
      status: STATUS_LABEL[c.status] ?? c.status,
      lastEmailedAt: c.lastEmailedAt ? c.lastEmailedAt.toISOString().slice(0, 10) : "",
    });
  }
  styleHeader(ws);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: SHEET_COLUMNS.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** The blank import template, with an example row and a sheet that explains each column. */
export async function importTemplateWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = PRODUCT_NAME;
  const ws = wb.addWorksheet("Contacts");
  const columns = SHEET_COLUMNS.filter((c) => c.field !== "status" && c.field !== "lastEmailedAt");
  ws.columns = columns.map((c) => ({ header: c.header, key: c.field, width: c.width }));
  ws.addRow({
    company: "Example Motors Ltd",
    email: "info@examplemotors.co.ke",
    otherEmails: "sales@examplemotors.co.ke",
    phone: "0700 000 000",
    category: "Automotive",
    segment: "Car dealer",
    address: "Ngong Rd, Nairobi",
    website: "examplemotors.co.ke",
    notes: "Delete this example row before importing",
    tags: "Nairobi; Q4 campaign",
  });
  ws.getRow(2).font = { italic: true, color: { argb: "FF7A6A5A" } };
  styleHeader(ws);

  const help = wb.addWorksheet("How to fill this in");
  help.columns = [
    { header: "Column", key: "column", width: 18 },
    { header: "What to put there", key: "what", width: 90 },
  ];
  const rows: Array<[string, string]> = [
    ["Company", "Required. The business name. Rows without one are skipped."],
    ["Email", "The address emails go to. Business addresses such as info@ or hello@ are best. Several in one cell: the first is used, the rest go to Other emails."],
    ["Other emails", "Optional further addresses, separated by ; . They are kept for reference and never emailed automatically."],
    ["Phone, Address, Website", "Optional, for your reference."],
    ["Category, Segment", "Optional. Used to choose who gets a campaign, e.g. Category Automotive, Segment Car dealer."],
    ["Notes", "Optional notes for your team."],
    ["Tags", "Optional labels separated by ; , e.g. Nairobi; Q4 campaign. Campaigns can go to one tag."],
    ["Status", "Leave out. If a file has Unsubscribed or Bounced in a Status column, that is kept for new contacts."],
    ["Duplicates", "One contact per email address. Importing again updates the details and never re-subscribes anyone who unsubscribed."],
    ["Merge fields", `Templates can use ${MERGE_FIELDS.map((f) => `{{${f.key}}}`).join(", ")}.`],
    ["The law", "Kenya's Data Protection Act covers direct marketing: use publicly listed business details, say who you are, and let people opt out. Every email carries an unsubscribe link automatically."],
  ];
  for (const [column, what] of rows) help.addRow({ column, what });
  help.getColumn("what").alignment = { wrapText: true, vertical: "top" };
  styleHeader(help);
  help.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND.dark } };
  for (let i = 2; i <= rows.length + 1; i++) help.getRow(i).getCell(1).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

