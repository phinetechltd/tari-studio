"use client";

import { Archive, LoaderIcon, Save, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import type { EmailBrand } from "@/lib/marketing-email";

import { EmailDesigner, type EmailDesign } from "./email-designer";

interface TemplateValue extends EmailDesign {
  name: string;
}

type Message = { ok: boolean; text: string } | null;

/** Creates or edits a marketing email template, with a live preview and a test send. */
export function TemplateEditor({ id, initial, brand, plansFrom }: { id: string | null; initial: TemplateValue; brand: EmailBrand; plansFrom: string }) {
  const router = useRouter();
  const [value, setValue] = useState<TemplateValue>(initial);
  const [busy, setBusy] = useState<null | "save" | "test" | "archive">(null);
  const [message, setMessage] = useState<Message>(null);
  const [dirty, setDirty] = useState(false);

  const payload = () => ({ name: value.name, subject: value.subject, preheader: value.preheader || null, heroImage: value.heroImage || null, body: value.body });

  const save = async () => {
    setBusy("save");
    setMessage(null);
    const r = id ? await callApi<{ template: { id: string } }>(`/api/platform/marketing/templates/${id}`, "PUT", payload()) : await callApi<{ template: { id: string } }>("/api/platform/marketing/templates", "POST", payload());
    setBusy(null);
    if (!r.ok || !r.data) {
      setMessage({ ok: false, text: r.error?.message ?? "Could not save the template." });
      return;
    }
    setDirty(false);
    setMessage({ ok: true, text: "Saved." });
    if (!id) router.replace(`/platform/marketing/templates/${r.data.template.id}`);
    else router.refresh();
  };

  const test = async () => {
    setBusy("test");
    setMessage(null);
    const r = await callApi<{ to: string }>("/api/platform/marketing/test", "POST", { content: { subject: value.subject, preheader: value.preheader || null, heroImage: value.heroImage || null, body: value.body } });
    setBusy(null);
    setMessage(r.ok && r.data ? { ok: true, text: `Test sent to ${r.data.to}. Check the inbox (and the spam folder) on your phone and computer.` } : { ok: false, text: r.error?.message ?? "Could not send the test." });
  };

  const archive = async () => {
    if (!id || !window.confirm(`Archive "${value.name}"? Emails already sent keep their own copy.`)) return;
    setBusy("archive");
    const r = await callApi(`/api/platform/marketing/templates/${id}`, "DELETE");
    setBusy(null);
    if (r.ok) router.push("/platform/marketing/templates");
    else setMessage({ ok: false, text: r.error?.message ?? "Could not archive it." });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[220px] flex-1 text-sm">
          <span className="label">Template name (only you see it)</span>
          <input
            className="input"
            value={value.name}
            maxLength={80}
            onChange={(e) => {
              setValue({ ...value, name: e.target.value });
              setDirty(true);
            }}
            placeholder="e.g. Schools: term 1 offer"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy !== null} onClick={() => void save()}>
            {busy === "save" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
          </button>
          <button type="button" className="btn-quiet" disabled={busy !== null} onClick={() => void test()}>
            {busy === "test" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send me a test
          </button>
          {id ? (
            <Link href={`/platform/marketing/send?template=${id}`} className={dirty ? "btn-quiet pointer-events-none opacity-50" : "btn-quiet"} aria-disabled={dirty} title={dirty ? "Save first" : undefined}>
              Use in an email
            </Link>
          ) : null}
          {id ? (
            <button type="button" className="btn-ghost" disabled={busy !== null} onClick={() => void archive()}>
              <Archive className="h-4 w-4" /> Archive
            </button>
          ) : null}
        </div>
      </div>
      {message && (
        <p className={message.ok ? "text-sm text-success" : "text-sm text-danger"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      <EmailDesigner
        value={value}
        onChange={(next) => {
          setValue({ ...value, ...next });
          setDirty(true);
        }}
        brand={brand}
        plansFrom={plansFrom}
      />
    </div>
  );
}
