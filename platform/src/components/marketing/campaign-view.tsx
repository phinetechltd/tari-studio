"use client";

import { LoaderIcon, OctagonX } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { callApi } from "@/components/json-form";
import { Badge, StatCard, formatDateTime } from "@/components/ui";
import { CAMPAIGN_STATUS, SEND_STATUS } from "@/lib/marketing-labels";
import { cn } from "@/lib/utils";

interface Detail {
  campaign: { id: string; name: string; kind: string; subject: string; status: string; total: number; sent: number; failed: number; skipped: number; createdAt: string; startedAt: string | null; finishedAt: string | null };
  sends: Array<{ id: string; email: string; status: string; error: string | null; sentAt: string | null; contact: { id: string; company: string } }>;
  count: number;
  page: number;
  pageSize: number;
}

const FILTERS = [
  { value: "", label: "All" },
  { value: "SENT", label: "Sent" },
  { value: "QUEUED", label: "Waiting" },
  { value: "FAILED", label: "Failed" },
  { value: "SKIPPED", label: "Skipped" },
];

/** A campaign's live progress (refreshes every few seconds while sending) and its recipients. */
export function CampaignView({ id, initial, previewHtml, perMinute }: { id: string; initial: Detail; previewHtml: string; perMinute: number }) {
  const [data, setData] = useState(initial);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = data.campaign;
  const live = c.status === "QUEUED" || c.status === "SENDING";

  const load = useCallback(async () => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (page > 1) p.set("page", String(page));
    const r = await callApi<Detail>(`/api/platform/marketing/campaigns/${id}?${p}`, "GET");
    if (r.ok && r.data) setData(r.data);
  }, [id, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 4000);
    return () => clearInterval(t);
  }, [live, load]);

  const cancel = async () => {
    if (!window.confirm("Stop this campaign? Emails not sent yet will be skipped. This cannot be undone.")) return;
    setBusy(true);
    const r = await callApi(`/api/platform/marketing/campaigns/${id}`, "PATCH", { action: "cancel" });
    setBusy(false);
    if (!r.ok) setError(r.error?.message ?? "Could not stop it.");
    await load();
  };

  const done = c.sent + c.failed + c.skipped;
  const left = Math.max(0, c.total - done);
  const pct = c.total ? Math.round((done / c.total) * 100) : 0;
  const s = CAMPAIGN_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const };
  const pages = Math.max(1, Math.ceil(data.count / data.pageSize));

  return (
    <div className="space-y-6">
      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={s.tone}>{s.label}</Badge>
          {live ? <LoaderIcon className="h-4 w-4 animate-spin text-muted" aria-hidden /> : null}
          <p className="min-w-0 flex-1 truncate text-sm text-muted">Subject: <span className="text-ink">{c.subject}</span></p>
          {live ? (
            <button type="button" className="btn-danger min-h-[36px] text-sm" disabled={busy} onClick={() => void cancel()}>
              <OctagonX className="h-4 w-4" /> Stop sending
            </button>
          ) : null}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-wash/[0.08]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs text-muted">
          {live && left > 0 ? `${left.toLocaleString("en-KE")} left · about ${Math.max(1, Math.ceil(left / Math.max(1, perMinute)))} min at ${perMinute} a minute · ` : ""}
          Created {formatDateTime(c.createdAt)}
          {c.finishedAt ? ` · finished ${formatDateTime(c.finishedAt)}` : ""}
        </p>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Sent" value={c.sent.toLocaleString("en-KE")} />
        <StatCard label="Waiting" value={left.toLocaleString("en-KE")} />
        <StatCard label="Failed" value={c.failed.toLocaleString("en-KE")} />
        <StatCard label="Skipped (unsubscribed, bounced, stopped)" value={c.skipped.toLocaleString("en-KE")} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section aria-labelledby="recipients">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="recipients" className="flex-1 text-base font-semibold">
              Recipients
            </h2>
            <div className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <button key={f.value} type="button" aria-pressed={status === f.value} onClick={() => { setStatus(f.value); setPage(1); }} className={cn("rounded-full px-3 py-1 text-xs", status === f.value ? "bg-primary/15 font-medium text-ink ring-1 ring-primary/40" : "text-muted hover:text-ink")}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="relative overflow-x-auto rounded-card border border-wash/[0.08]">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-3 py-2.5 font-medium">Contact</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.sends.length === 0 ? (
                  <tr><td colSpan={3} className="px-3 py-8 text-center text-muted">Nobody here.</td></tr>
                ) : (
                  data.sends.map((r) => {
                    const st = SEND_STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
                    return (
                      <tr key={r.id}>
                        <td className="px-3 py-2.5">
                          <p className="text-ink">{r.contact.company}</p>
                          <p className="text-xs text-muted">{r.email}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone={st.tone}>{st.label}</Badge>
                          {r.error ? <p className="mt-1 max-w-[260px] text-xs text-muted">{r.error}</p> : null}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-muted">{r.sentAt ? formatDateTime(r.sentAt) : "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="mt-3 flex items-center justify-between text-sm text-muted">
              <span>Page {data.page} of {pages}</span>
              <div className="flex gap-2">
                <button type="button" className="btn-quiet min-h-[36px] text-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <button type="button" className="btn-quiet min-h-[36px] text-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">
            Failed sends are not retried automatically. Fix the address on <Link href="/platform/marketing/contacts" className="underline">Contacts</Link> and send them a single email.
          </p>
        </section>

        <section aria-labelledby="as-sent">
          <h2 id="as-sent" className="mb-3 text-base font-semibold">
            The email
          </h2>
          <div className="overflow-hidden rounded-2xl border border-line bg-[#f6efe2]">
            <iframe title="The email as sent" srcDoc={previewHtml} sandbox="" className="block h-[720px] w-full border-0" />
          </div>
          <p className="mt-2 text-xs text-muted">Shown with example values; each contact got their own.</p>
        </section>
      </div>
    </div>
  );
}
