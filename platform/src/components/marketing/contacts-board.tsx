"use client";

import { Download, FileSpreadsheet, LoaderIcon, Mail, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { callApi } from "@/components/json-form";
import { Badge, formatDate } from "@/components/ui";
import { CONTACT_STATUS } from "@/lib/marketing-labels";

import { uploadForm } from "./upload";

export interface Contact {
  id: string;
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
  source: string | null;
  status: string;
  lastEmailedAt: string | Date | null;
}

export interface ContactPage {
  items: Contact[];
  total: number;
  page: number;
  pageSize: number;
  categories: Array<{ value: string; count: number }>;
  tags: Array<{ value: string; count: number }>;
  counts: { all: number; emailable: number; unsubscribed: number; bounced: number; noEmail: number };
}

interface Filter {
  q: string;
  category: string;
  tag: string;
  status: string;
}

const qs = (f: Filter, page?: number) => {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.category) p.set("category", f.category);
  if (f.tag) p.set("tag", f.tag);
  if (f.status) p.set("status", f.status);
  if (page && page > 1) p.set("page", String(page));
  return p.toString();
};

/** Platform admin -> Marketing -> Contacts. */
export function ContactsBoard({ initial }: { initial: ContactPage }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<Filter>({ q: "", category: "", tag: "", status: "" });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);

  const load = useCallback(async (f: Filter, p: number) => {
    setLoading(true);
    const r = await callApi<ContactPage>(`/api/platform/marketing/contacts?${qs(f, p)}`, "GET");
    setLoading(false);
    if (r.ok && r.data) {
      setData(r.data);
      setError(null);
    } else setError(r.error?.message ?? "Could not load contacts.");
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => void load(filter, page), filter.q ? 300 : 0);
    return () => clearTimeout(t);
  }, [filter, page, load]);

  const setF = (patch: Partial<Filter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(1);
    setSelected(new Set());
  };

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const pageIds = data.items.map((c) => c.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  const remove = async (ids: string[]) => {
    if (!window.confirm(ids.length === 1 ? "Delete this contact for good, with its email history?" : `Delete ${ids.length} contacts for good, with their email history?`)) return;
    const r = await callApi("/api/platform/marketing/contacts", "DELETE", { ids });
    if (!r.ok) setError(r.error?.message ?? "Could not delete.");
    setSelected(new Set());
    await load(filter, page);
    router.refresh();
  };

  const emailSelected = () => {
    const ids = [...selected];
    try {
      window.sessionStorage.setItem("marketing-selection", JSON.stringify(ids));
    } catch {
      /* storage blocked: the URL carries them instead */
    }
    router.push(ids.length <= 40 ? `/platform/marketing/send?contacts=${ids.join(",")}` : "/platform/marketing/send?contacts=selection");
  };

  const filtered = Boolean(filter.q || filter.category || filter.tag || filter.status);
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-xs">
        <Chip active={!filter.status} onClick={() => setF({ status: "" })}>
          All {data.counts.all}
        </Chip>
        <Chip active={filter.status === "ACTIVE"} onClick={() => setF({ status: "ACTIVE" })}>
          Active {data.counts.all - data.counts.unsubscribed - data.counts.bounced}
        </Chip>
        <Chip active={filter.status === "NO_EMAIL"} onClick={() => setF({ status: "NO_EMAIL" })}>
          No email yet {data.counts.noEmail}
        </Chip>
        <Chip active={filter.status === "UNSUBSCRIBED"} onClick={() => setF({ status: "UNSUBSCRIBED" })}>
          Unsubscribed {data.counts.unsubscribed}
        </Chip>
        <Chip active={filter.status === "BOUNCED"} onClick={() => setF({ status: "BOUNCED" })}>
          Bounced {data.counts.bounced}
        </Chip>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-[220px] flex-[2]">
          <span className="sr-only">Search contacts</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-9" value={filter.q} onChange={(e) => setF({ q: e.target.value })} placeholder="Search company, email, segment, address…" />
        </label>
        <label className="min-w-[150px] flex-1 text-sm">
          <span className="sr-only">Category</span>
          <select className="input" value={filter.category} onChange={(e) => setF({ category: e.target.value })}>
            <option value="">All categories</option>
            {data.categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.value} ({c.count})
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[140px] flex-1 text-sm">
          <span className="sr-only">Tag</span>
          <select className="input" value={filter.tag} onChange={(e) => setF({ tag: e.target.value })}>
            <option value="">All tags</option>
            {data.tags.map((t) => (
              <option key={t.value} value={t.value}>
                {t.value} ({t.count})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
          <Plus className="h-4 w-4" /> Add contact
        </button>
        <button type="button" className="btn-quiet" onClick={() => setImporting(true)}>
          <Upload className="h-4 w-4" /> Import from Excel
        </button>
        <a href={`/api/platform/marketing/contacts/export?${qs(filter)}`} className="btn-quiet">
          <Download className="h-4 w-4" /> Export{filtered ? " these" : ""} to Excel
        </a>
        <a href="/api/platform/marketing/contacts/template" className="btn-ghost">
          <FileSpreadsheet className="h-4 w-4" /> Import template
        </a>
        {filtered && (filter.category || filter.tag) ? (
          <Link
            href={`/platform/marketing/send?${new URLSearchParams({ ...(filter.category ? { category: filter.category } : {}), ...(filter.tag ? { tag: filter.tag } : {}) }).toString()}`}
            className="btn-ghost"
          >
            <Mail className="h-4 w-4" /> Email this group
          </Link>
        ) : null}
        {loading && <LoaderIcon className="h-4 w-4 animate-spin text-muted" aria-label="Loading" />}
      </div>

      {error && (
        <p className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {selected.size > 0 && (
        <div className="sticky top-[64px] z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-raised/95 px-4 py-2.5 shadow-lg backdrop-blur" role="region" aria-label="Selected contacts">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <button type="button" className="btn-primary min-h-[36px] text-sm" onClick={emailSelected}>
            <Mail className="h-4 w-4" /> Email selected
          </button>
          <button type="button" className="btn-danger min-h-[36px] text-sm" onClick={() => void remove([...selected])}>
            <Trash2 className="h-4 w-4" /> Delete
          </button>
          <button type="button" className="btn-ghost min-h-[36px] text-sm" onClick={() => setSelected(new Set())}>
            Clear
          </button>
        </div>
      )}

      <div className="relative overflow-x-auto rounded-card border border-wash/[0.08]">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allOnPage}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      for (const id of pageIds) {
                        if (allOnPage) next.delete(id);
                        else next.add(id);
                      }
                      return next;
                    })
                  }
                />
              </th>
              <th className="px-3 py-2.5 font-medium">Company</th>
              <th className="px-3 py-2.5 font-medium">Email</th>
              <th className="px-3 py-2.5 font-medium">Category</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Last emailed</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted">
                  {data.counts.all === 0 ? "No contacts yet. Import a spreadsheet or add one by hand." : "No contacts match."}
                </td>
              </tr>
            ) : (
              data.items.map((c) => {
                const s = CONTACT_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const };
                return (
                  <tr key={c.id} className={selected.has(c.id) ? "bg-primary/[0.04]" : undefined}>
                    <td className="px-3 py-2.5 align-top">
                      <input type="checkbox" aria-label={`Select ${c.company}`} checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    </td>
                    <td className="max-w-[260px] px-3 py-2.5 align-top">
                      <p className="font-medium text-ink">{c.company}</p>
                      <p className="truncate text-xs text-muted">{[c.segment, c.address].filter(Boolean).join(" · ")}</p>
                      {c.tags.length ? <p className="mt-0.5 truncate text-[11px] text-muted">{c.tags.join(" · ")}</p> : null}
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5 align-top">
                      {c.email ? <p className="truncate">{c.email}</p> : <p className="text-xs text-warning">No email yet</p>}
                      {c.otherEmails.length ? <p className="text-xs text-muted">+{c.otherEmails.length} more</p> : null}
                    </td>
                    <td className="px-3 py-2.5 align-top text-xs text-muted">{c.category ?? "—"}</td>
                    <td className="px-3 py-2.5 align-top">
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </td>
                    <td className="px-3 py-2.5 align-top text-xs text-muted">{c.lastEmailedAt ? formatDate(c.lastEmailedAt) : "Never"}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right align-top">
                      {c.email && c.status === "ACTIVE" ? (
                        <Link href={`/platform/marketing/send?contact=${c.id}`} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label={`Email ${c.company}`} title="Email this contact">
                          <Mail className="h-4 w-4" />
                        </Link>
                      ) : null}
                      <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label={`Edit ${c.company}`} title="Edit" onClick={() => setEditing(c)}>
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-danger" aria-label={`Delete ${c.company}`} title="Delete" onClick={() => void remove([c.id])}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-muted">
        <span>
          {data.total.toLocaleString("en-KE")} contact{data.total === 1 ? "" : "s"}
          {pages > 1 ? ` · page ${data.page} of ${pages}` : ""}
        </span>
        {pages > 1 && (
          <div className="flex gap-2">
            <button type="button" className="btn-quiet min-h-[36px] text-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button type="button" className="btn-quiet min-h-[36px] text-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </div>
        )}
      </div>

      <ContactDialog
        contact={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await load(filter, page);
          router.refresh();
        }}
      />
      <ImportDialog
        open={importing}
        onClose={() => setImporting(false)}
        onImported={async () => {
          await load(filter, 1);
          setPage(1);
          router.refresh();
        }}
      />
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={active ? "rounded-full border border-primary/40 bg-primary/15 px-3 py-1.5 font-medium text-ink" : "rounded-full border border-line px-3 py-1.5 text-muted hover:text-ink"}>
      {children}
    </button>
  );
}

function useDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

const dialogClass = "m-auto w-[min(640px,calc(100vw-2rem))] rounded-3xl border border-wash/[0.1] bg-raised p-0 text-ink shadow-2xl backdrop:bg-black/60";

function DialogHead({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-line px-5 py-4">
      <h2 id={id} className="flex-1 text-base font-semibold">
        {title}
      </h2>
      <button type="button" onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label="Close">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/** Add or edit one contact. */
function ContactDialog({ contact, onClose, onSaved }: { contact: Contact | "new" | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const ref = useDialog(contact !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = contact && contact !== "new" ? contact : null;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (k: string) => String(d.get(k) ?? "").trim();
    const body = {
      company: text("company"),
      email: text("email") || null,
      phone: text("phone") || null,
      category: text("category") || null,
      segment: text("segment") || null,
      address: text("address") || null,
      website: text("website") || null,
      notes: text("notes") || null,
      tags: text("tags")
        .split(/[;,]/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10),
      ...(editing ? { status: text("status") } : {}),
    };
    setBusy(true);
    setError(null);
    const r = editing ? await callApi(`/api/platform/marketing/contacts/${editing.id}`, "PATCH", body) : await callApi("/api/platform/marketing/contacts", "POST", body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error?.message ?? "Could not save.");
      return;
    }
    await onSaved();
  };

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="contact-title" className={dialogClass}>
      {contact !== null && (
        <form key={editing?.id ?? "new"} onSubmit={(e) => void submit(e)}>
          <DialogHead id="contact-title" title={editing ? `Edit ${editing.company}` : "Add a contact"} onClose={onClose} />
          <div className="grid max-h-[65vh] gap-3 overflow-y-auto p-5 sm:grid-cols-2">
            <Field name="company" label="Company" defaultValue={editing?.company} required wide />
            <Field name="email" label="Email" type="email" defaultValue={editing?.email ?? ""} />
            <Field name="phone" label="Phone" defaultValue={editing?.phone ?? ""} />
            <Field name="category" label="Category" defaultValue={editing?.category ?? ""} placeholder="e.g. Automotive" />
            <Field name="segment" label="Segment" defaultValue={editing?.segment ?? ""} placeholder="e.g. Car dealer" />
            <Field name="website" label="Website" defaultValue={editing?.website ?? ""} />
            <Field name="address" label="Address" defaultValue={editing?.address ?? ""} />
            <Field name="tags" label="Tags (separate with ;)" defaultValue={editing?.tags.join("; ") ?? ""} wide />
            <label className="text-sm sm:col-span-2">
              <span className="label">Notes</span>
              <textarea name="notes" className="input min-h-[80px] py-2" defaultValue={editing?.notes ?? ""} maxLength={1000} />
            </label>
            {editing ? (
              <label className="text-sm">
                <span className="label">Status</span>
                <select name="status" className="input" defaultValue={editing.status}>
                  <option value="ACTIVE">Active</option>
                  <option value="UNSUBSCRIBED">Unsubscribed</option>
                  <option value="BOUNCED">Bounced</option>
                </select>
                {editing.status === "UNSUBSCRIBED" ? <span className="mt-1 block text-xs text-warning">They asked not to be emailed. Only make them active again if they asked to be.</span> : null}
              </label>
            ) : null}
            {editing?.otherEmails.length ? <p className="text-xs text-muted sm:col-span-2">Other emails on file: {editing.otherEmails.join(", ")}</p> : null}
            {editing?.source ? <p className="text-xs text-muted sm:col-span-2">Source: {editing.source}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4">
            {error && (
              <p className="w-full text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy && <LoaderIcon className="h-4 w-4 animate-spin" />} Save
            </button>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function Field(props: { name: string; label: string; defaultValue?: string; type?: string; required?: boolean; placeholder?: string; wide?: boolean }) {
  return (
    <label className={props.wide ? "text-sm sm:col-span-2" : "text-sm"}>
      <span className="label">{props.label}</span>
      <input name={props.name} type={props.type ?? "text"} className="input" defaultValue={props.defaultValue} required={props.required} placeholder={props.placeholder} />
    </label>
  );
}

interface ImportSummary {
  file: string;
  dryRun: boolean;
  sheets: Array<{ name: string; rows: number }>;
  skippedSheets: string[];
  problems: Array<{ sheet: string; row: number; reason: string }>;
  duplicatesInFile: number;
  created: number;
  updated: number;
  unchanged: number;
  withoutEmail: number;
  suppressedKept: number;
}

/** Import from Excel: check the file first (nothing is saved), then import. */
function ImportDialog({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: () => Promise<void> }) {
  const ref = useDialog(open);
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; mfa: boolean } | null>(null);

  const reset = () => {
    setFile(null);
    setSummary(null);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const run = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    if (dryRun) form.append("dryRun", "1");
    const r = await uploadForm<ImportSummary>("/api/platform/marketing/contacts/import", form);
    setBusy(false);
    if (!r.ok || !r.data) {
      setError({ text: r.error ?? "The file could not be imported.", mfa: r.code === "MFA_REQUIRED" });
      return;
    }
    setSummary(r.data);
    if (!dryRun) await onImported();
  };

  const close = () => {
    reset();
    onClose();
  };

  return (
    <dialog ref={ref} onClose={close} aria-labelledby="import-title" className={dialogClass}>
      <DialogHead id="import-title" title="Import contacts from Excel" onClose={close} />
      <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5 text-sm">
        <p className="text-muted">
          An .xlsx workbook or a .csv file. Every sheet with a Company column is read; Email, Phone, Category, Segment, Address, Website and Notes are picked up by their headers. One contact per email; importing again updates details and never re-subscribes anyone who unsubscribed.{" "}
          <a href="/api/platform/marketing/contacts/template" className="text-primary underline">
            Download the template
          </a>
          .
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSummary(null);
              setError(null);
            }}
            className="block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-wash/[0.08] file:px-4 file:py-2 file:text-sm file:text-ink"
          />
        </div>
        {error && (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-danger" role="alert">
            {error.text}{" "}
            {error.mfa ? (
              <Link href="/security" className="underline">
                Open Security
              </Link>
            ) : null}
          </p>
        )}
        {summary && (
          <div className="space-y-3 rounded-xl border border-line p-4" role="status">
            <p className="font-medium text-ink">{summary.dryRun ? `Checked ${summary.file}. Nothing is saved yet.` : `Imported ${summary.file}.`}</p>
            <ul className="grid gap-1 sm:grid-cols-2">
              <li>{summary.dryRun ? "New contacts to add" : "Added"}: <strong>{summary.created}</strong></li>
              <li>{summary.dryRun ? "Existing to update" : "Updated"}: <strong>{summary.updated}</strong></li>
              <li>Already up to date: {summary.unchanged}</li>
              <li>Without an email (kept to fill in): {summary.withoutEmail}</li>
              <li>Repeated in the file (merged): {summary.duplicatesInFile}</li>
              {summary.suppressedKept ? <li>Unsubscribed or bounced, kept that way: {summary.suppressedKept}</li> : null}
            </ul>
            <p className="text-xs text-muted">
              Sheets read: {summary.sheets.map((s) => `${s.name} (${s.rows})`).join(", ") || "none"}
              {summary.skippedSheets.length ? ` · skipped (no Company column): ${summary.skippedSheets.join(", ")}` : ""}
            </p>
            {summary.problems.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-warning">{summary.problems.length} row{summary.problems.length === 1 ? "" : "s"} need a look</summary>
                <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                  {summary.problems.map((p, i) => (
                    <li key={i}>
                      {p.sheet}, row {p.row}: {p.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-4">
        {!summary || summary.dryRun ? (
          <>
            <button type="button" className="btn-quiet" disabled={!file || busy} onClick={() => void run(true)}>
              {busy && !summary ? <LoaderIcon className="h-4 w-4 animate-spin" /> : null} Check the file
            </button>
            <button type="button" className="btn-primary" disabled={!file || busy || !summary} onClick={() => void run(false)} title={!summary ? "Check the file first" : undefined}>
              {busy && summary ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Import {summary ? summary.created + summary.updated : ""} contacts
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={close}>
            Done
          </button>
        )}
        <button type="button" className="btn-ghost" onClick={close}>
          {summary && !summary.dryRun ? "Close" : "Cancel"}
        </button>
      </div>
    </dialog>
  );
}
