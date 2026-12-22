"use client";

import { LoaderIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import { callApi } from "@/components/json-form";

/** Marketing settings: emails per minute and the footer. */
export function MarketingSettingsForm({ initial }: { initial: { perMinute: number; footer: string } }) {
  const [perMinute, setPerMinute] = useState(String(initial.perMinute));
  const [footer, setFooter] = useState(initial.footer);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const r = await callApi("/api/platform/marketing/settings", "PUT", { perMinute: Number(perMinute), footer });
    setBusy(false);
    setMessage(r.ok ? { ok: true, text: "Saved. New batches use these settings." } : { ok: false, text: r.error?.message ?? "Could not save." });
  };

  return (
    <form onSubmit={(e) => void save(e)} className="card space-y-4 p-5">
      <label className="block text-sm">
        <span className="label">Emails per minute</span>
        <input className="input max-w-[160px]" type="number" min={1} max={120} value={perMinute} onChange={(e) => setPerMinute(e.target.value)} />
        <span className="mt-1 block text-xs text-muted">Most business mail servers allow 20 to 60 a minute. At 20, 300 emails take about 15 minutes.</span>
      </label>
      <label className="block text-sm">
        <span className="label">Footer</span>
        <textarea className="input min-h-[110px] py-2" value={footer} maxLength={600} onChange={(e) => setFooter(e.target.value)} />
        <span className="mt-1 block text-xs text-muted">Who you are and why they get this email. Merge fields such as {"{{company}}"} work here too.</span>
      </label>
      {message && (
        <p className={message.ok ? "text-sm text-success" : "text-sm text-danger"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      <button type="submit" className="btn-primary" disabled={busy}>
        {busy && <LoaderIcon className="h-4 w-4 animate-spin" />} Save settings
      </button>
    </form>
  );
}
