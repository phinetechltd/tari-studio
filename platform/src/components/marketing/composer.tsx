"use client";

import { LoaderIcon, Mail, Search, Send, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { callApi } from "@/components/json-form";
import type { EmailBrand } from "@/lib/marketing-email";
import { cn } from "@/lib/utils";

import { EmailDesigner, type EmailDesign } from "./email-designer";

export interface ComposerTemplate {
  id: string;
  name: string;
  subject: string;
  preheader: string | null;
  heroImage: string | null;
  body: string;
}

interface Pick {
  id: string;
  company: string;
  email: string | null;
  status?: string;
}

type Mode = "all" | "filter" | "contacts" | "single";

export interface ComposerProps {
  templates: ComposerTemplate[];
  categories: Array<{ value: string; count: number }>;
  tags: Array<{ value: string; count: number }>;
  emailable: number;
  brand: EmailBrand;
  plansFrom: string;
  perMinute: number;
  mfa: boolean;
  prefill: { templateId?: string; contact?: Pick; contactIds?: string[] | "selection"; category?: string; tag?: string };
}

const designOf = (t: ComposerTemplate | undefined): EmailDesign => ({ subject: t?.subject ?? "", preheader: t?.preheader ?? "", heroImage: t?.heroImage ?? "", body: t?.body ?? "" });

/** Platform admin -> Marketing -> Send an email: to a group, a selection or one address. */
export function Composer(props: ComposerProps) {
  const router = useRouter();
  const startTemplate = props.templates.find((t) => t.id === props.prefill.templateId) ?? props.templates[0];
  const [templateId, setTemplateId] = useState(startTemplate?.id ?? "");
  const [design, setDesign] = useState<EmailDesign>(designOf(startTemplate));
  const [edited, setEdited] = useState(false);

  const [mode, setMode] = useState<Mode>(props.prefill.contact ? "single" : props.prefill.contactIds ? "contacts" : props.prefill.category || props.prefill.tag ? "filter" : "all");
  const [categories, setCategories] = useState<string[]>(props.prefill.category ? [props.prefill.category] : []);
  const [tags, setTags] = useState<string[]>(props.prefill.tag ? [props.prefill.tag] : []);
  const [contactIds, setContactIds] = useState<string[]>(Array.isArray(props.prefill.contactIds) ? props.prefill.contactIds : []);
  const [single, setSingle] = useState<{ contact: Pick | null; email: string; company: string }>({ contact: props.prefill.contact ?? null, email: "", company: "" });

  const [count, setCount] = useState<{ count: number; sample: Array<{ company: string; email: string | null }> } | null>(null);
  const [counting, setCounting] = useState(false);
  const [busy, setBusy] = useState<null | "send" | "test">(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string; mfa?: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);

  // A large selection from the contacts page arrives through session storage.
  useEffect(() => {
    if (props.prefill.contactIds !== "selection") return;
    try {
      const ids = JSON.parse(window.sessionStorage.getItem("marketing-selection") ?? "[]") as unknown;
      if (Array.isArray(ids)) setContactIds(ids.filter((x): x is string => typeof x === "string").slice(0, 5000));
    } catch {
      /* nothing stored */
    }
  }, [props.prefill.contactIds]);

  const audience = mode === "all" ? { type: "all" as const } : mode === "filter" ? { type: "filter" as const, categories, tags } : mode === "contacts" ? { type: "contacts" as const, contactIds } : null;
  const audienceKey = JSON.stringify(audience);

  useEffect(() => {
    if (!audience || (audience.type === "contacts" && audience.contactIds.length === 0)) {
      setCount(audience ? { count: 0, sample: [] } : null);
      return;
    }
    setCounting(true);
    const t = setTimeout(async () => {
      const r = await callApi<{ count: number; sample: Array<{ company: string; email: string | null }> }>("/api/platform/marketing/campaigns/audience", "POST", { audience });
      setCounting(false);
      if (r.ok && r.data) setCount(r.data);
    }, 250);
    return () => clearTimeout(t);
    // audienceKey stands for the audience's contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceKey]);

  const chooseTemplate = (id: string) => {
    if (edited && !window.confirm("Replace your changes with this template?")) return;
    setTemplateId(id);
    setDesign(designOf(props.templates.find((t) => t.id === id)));
    setEdited(false);
  };

  const content = () => ({ subject: design.subject, preheader: design.preheader || null, heroImage: design.heroImage || null, body: design.body });
  const recipients = mode === "single" ? (single.contact || single.email ? 1 : 0) : (count?.count ?? 0);
  const minutes = Math.max(1, Math.ceil(recipients / Math.max(1, props.perMinute)));

  const test = async () => {
    setBusy("test");
    setMessage(null);
    const r = await callApi<{ to: string }>("/api/platform/marketing/test", "POST", { content: content(), contactId: mode === "single" ? (single.contact?.id ?? null) : null });
    setBusy(null);
    setMessage(r.ok && r.data ? { ok: true, text: `Test sent to ${r.data.to}.` } : { ok: false, text: r.error?.message ?? "Could not send the test." });
  };

  const send = async () => {
    setBusy("send");
    setMessage(null);
    const body = {
      templateId: templateId || null,
      content: content(),
      ...(mode === "single" ? { single: single.contact ? { contactId: single.contact.id } : { email: single.email.trim(), company: single.company.trim() || undefined } } : { audience }),
    };
    const r = await callApi<{ id: string; total: number }>("/api/platform/marketing/campaigns", "POST", body);
    setBusy(null);
    if (!r.ok || !r.data) {
      setConfirming(false);
      setMessage({ ok: false, text: r.error?.message ?? "Could not send.", mfa: r.error?.code === "MFA_REQUIRED" });
      return;
    }
    router.push(`/platform/marketing/campaigns/${r.data.id}`);
  };

  const ready = Boolean(design.subject.trim() && design.body.trim()) && recipients > 0;

  return (
    <div className="space-y-8">
      <section aria-labelledby="who" className="card p-5">
        <h2 id="who" className="mb-3 flex items-center gap-2 text-base font-semibold">
          <Users className="h-4 w-4 text-primary" /> 1. Who gets it
        </h2>
        <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Recipients">
          <Option active={mode === "all"} onClick={() => setMode("all")}>
            Everyone who can be emailed ({props.emailable})
          </Option>
          <Option active={mode === "filter"} onClick={() => setMode("filter")}>
            Categories or tags
          </Option>
          {contactIds.length > 0 || props.prefill.contactIds ? (
            <Option active={mode === "contacts"} onClick={() => setMode("contacts")}>
              Selected contacts ({contactIds.length})
            </Option>
          ) : null}
          <Option active={mode === "single"} onClick={() => setMode("single")}>
            One email
          </Option>
        </div>

        {mode === "filter" && (
          <div className="space-y-3">
            <Chips label="Categories" options={props.categories} chosen={categories} onChange={setCategories} />
            {props.tags.length > 0 && <Chips label="Tags" options={props.tags} chosen={tags} onChange={setTags} />}
            <p className="text-xs text-muted">Anyone in a chosen category or with a chosen tag gets it.</p>
          </div>
        )}

        {mode === "single" && <SinglePicker value={single} onChange={setSingle} />}

        {mode !== "single" && (
          <p className="mt-3 text-sm" role="status">
            {counting ? (
              <span className="inline-flex items-center gap-2 text-muted">
                <LoaderIcon className="h-4 w-4 animate-spin" /> Counting…
              </span>
            ) : count ? (
              <>
                <strong>{count.count.toLocaleString("en-KE")}</strong> {count.count === 1 ? "contact" : "contacts"} will get it
                {count.sample.length ? <span className="text-muted"> (e.g. {count.sample.slice(0, 3).map((s) => s.company).join(", ")})</span> : null}. Unsubscribed, bounced and contacts without an email are left out.
              </>
            ) : null}
          </p>
        )}
      </section>

      <section aria-labelledby="what" className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <h2 id="what" className="flex flex-1 items-center gap-2 text-base font-semibold">
            <Mail className="h-4 w-4 text-primary" /> 2. What it says
          </h2>
          <label className="min-w-[240px] text-sm">
            <span className="label">Template</span>
            <select className="input" value={templateId} onChange={(e) => chooseTemplate(e.target.value)}>
              {props.templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {props.templates.length === 0 && <option value="">No templates yet</option>}
            </select>
          </label>
        </div>
        <p className="text-sm text-muted">Changes here apply to this email only; the template stays as it is. {templateId ? <Link href={`/platform/marketing/templates/${templateId}`} className="text-primary underline">Edit the template itself</Link> : null}</p>
        <EmailDesigner
          value={design}
          onChange={(d) => {
            setDesign(d);
            setEdited(true);
          }}
          brand={props.brand}
          plansFrom={props.plansFrom}
        />
      </section>

      <section aria-labelledby="send" className="card flex flex-wrap items-center gap-3 p-5">
        <h2 id="send" className="sr-only">
          3. Send
        </h2>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-ink">{mode === "single" ? (single.contact ? `To ${single.contact.company} (${single.contact.email})` : single.email ? `To ${single.email}` : "Choose who gets it") : `To ${recipients.toLocaleString("en-KE")} contacts`}</p>
          {mode !== "single" && recipients > 0 ? <p className="text-xs text-muted">At {props.perMinute} a minute this takes about {minutes} minute{minutes === 1 ? "" : "s"}. You can stop it from the campaign page.</p> : null}
        </div>
        <button type="button" className="btn-quiet" disabled={busy !== null || !design.subject.trim()} onClick={() => void test()}>
          {busy === "test" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send me a test
        </button>
        <button type="button" className="btn-primary" disabled={busy !== null || !ready} onClick={() => setConfirming(true)}>
          <Send className="h-4 w-4" /> {mode === "single" ? "Send email" : "Send to all of them"}
        </button>
        {message && (
          <p className={cn("w-full text-sm", message.ok ? "text-success" : "text-danger")} role={message.ok ? "status" : "alert"}>
            {message.text}{" "}
            {message.mfa ? (
              <Link href="/security" className="underline">
                Open Security
              </Link>
            ) : null}
          </p>
        )}
        {mode !== "single" && !props.mfa ? <p className="w-full text-xs text-warning">Sending to many people at once needs two-factor sign-in. Turn it on under Security first.</p> : null}
      </section>

      <ConfirmSend
        open={confirming}
        bulk={mode !== "single"}
        recipients={recipients}
        subject={design.subject}
        minutes={minutes}
        busy={busy === "send"}
        onCancel={() => setConfirming(false)}
        onSend={() => void send()}
      />
    </div>
  );
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={active} onClick={onClick} className={active ? "rounded-full border border-primary/50 bg-primary/15 px-4 py-2 text-sm font-medium text-ink" : "rounded-full border border-line px-4 py-2 text-sm text-muted hover:text-ink"}>
      {children}
    </button>
  );
}

function Chips({ label, options, chosen, onChange }: { label: string; options: Array<{ value: string; count: number }>; chosen: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = chosen.includes(o.value);
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((c) => c !== o.value) : [...chosen, o.value])} className={on ? "rounded-full border border-primary/50 bg-primary/15 px-3 py-1 text-xs font-medium text-ink" : "rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-ink"}>
              {o.value} <span className="opacity-60">{o.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** One recipient: search the contact list, or type an address (it is added as a contact so unsubscribing works). */
function SinglePicker({ value, onChange }: { value: { contact: Pick | null; email: string; company: string }; onChange: (v: { contact: Pick | null; email: string; company: string }) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Pick[]>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await callApi<{ items: Pick[] }>(`/api/platform/marketing/contacts?q=${encodeURIComponent(q.trim())}`, "GET");
      setResults((r.data?.items ?? []).slice(0, 8));
      setOpen(true);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  if (value.contact) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line px-4 py-3 text-sm">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">{value.contact.company}</p>
          <p className="text-muted">{value.contact.email}</p>
        </div>
        <button type="button" className="btn-ghost min-h-[36px] text-sm" onClick={() => onChange({ contact: null, email: "", company: "" })}>
          <X className="h-4 w-4" /> Change
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div ref={boxRef} className="relative text-sm">
        <span className="label">Find a contact</span>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} placeholder="Company or email" />
        </div>
        {open && results.length > 0 && (
          <ul className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-raised p-1 shadow-2xl">
            {results.map((r) => {
              const usable = Boolean(r.email) && (r.status ?? "ACTIVE") === "ACTIVE";
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={!usable}
                    onClick={() => {
                      onChange({ contact: r, email: "", company: "" });
                      setOpen(false);
                    }}
                    className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-wash/[0.06] disabled:opacity-50"
                  >
                    <span className="text-ink">{r.company}</span>
                    <span className="text-xs text-muted">{r.email ?? "No email yet"}{usable ? "" : r.email ? " · cannot be emailed" : ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <label>
          <span className="label">Or an email address</span>
          <input className="input" type="email" value={value.email} onChange={(e) => onChange({ ...value, email: e.target.value })} placeholder="info@business.co.ke" />
        </label>
        <label>
          <span className="label">Company</span>
          <input className="input" value={value.company} onChange={(e) => onChange({ ...value, company: e.target.value })} placeholder="For {{company}}" />
        </label>
      </div>
    </div>
  );
}

function ConfirmSend(props: { open: boolean; bulk: boolean; recipients: number; subject: string; minutes: number; busy: boolean; onCancel: () => void; onSend: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) {
      setAgreed(false);
      d.showModal();
    }
    if (!props.open && d.open) d.close();
  }, [props.open]);

  return (
    <dialog ref={ref} onClose={props.onCancel} aria-labelledby="confirm-title" className="m-auto w-[min(480px,calc(100vw-2rem))] rounded-3xl border border-wash/[0.1] bg-raised p-0 text-ink shadow-2xl backdrop:bg-black/60">
      <div className="space-y-4 p-5 text-sm">
        <h2 id="confirm-title" className="text-base font-semibold">
          {props.bulk ? `Send to ${props.recipients.toLocaleString("en-KE")} contacts?` : "Send this email?"}
        </h2>
        <p className="text-muted">
          Subject: <span className="text-ink">{props.subject}</span>
        </p>
        {props.bulk ? (
          <>
            <p className="text-muted">It goes out over about {props.minutes} minute{props.minutes === 1 ? "" : "s"}. You can stop it on the next page.</p>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>These are business contacts, publicly listed or who agreed to hear from us. Each email says who we are and carries an unsubscribe link.</span>
            </label>
          </>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className="btn-primary" disabled={props.busy || (props.bulk && !agreed)} onClick={props.onSend}>
            {props.busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send now
          </button>
          <button type="button" className="btn-ghost" onClick={props.onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </dialog>
  );
}
