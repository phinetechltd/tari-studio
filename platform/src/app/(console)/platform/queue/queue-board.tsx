"use client";

import { LoaderIcon, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import { callApi } from "@/components/landing/order-events";
import { Badge, EmptyState, SectionTitle, StatCard, TableWrap } from "@/components/ui";
import type { QueueOverview } from "@/server/queue-admin";

const timeFmt = new Intl.DateTimeFormat("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

/** "3 min ago", "in 40 s": short, and good enough at a glance. */
function relative(iso: string | null, now: number): string {
  if (!iso) return "—";
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const a = Math.abs(s);
  const text = a < 60 ? `${a} s` : a < 3600 ? `${Math.round(a / 60)} min` : a < 86_400 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86_400)} d`;
  return s >= 0 ? `in ${text}` : `${text} ago`;
}

const STAGE: Record<string, { label: string; tone: "warning" | "info" | "success" }> = {
  queued: { label: "Waiting for a slot", tone: "warning" },
  starting: { label: "Starting", tone: "info" },
  rendering: { label: "Rendering", tone: "success" },
};

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <TableWrap>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </TableWrap>
  );
}

const td = "px-4 py-2.5 align-top";

/** The live view: refreshes every 10 seconds while the tab is open. */
export function QueueBoard({ initial }: { initial: QueueOverview }) {
  const [data, setData] = useState(initial);
  // Start from the server's clock so the first render matches it (no hydration mismatch), then tick.
  const [now, setNow] = useState(() => new Date(initial.at).getTime());
  useEffect(() => setNow(Date.now()), []);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const r = await callApi<QueueOverview>("/api/platform/queue");
    if (r.data) {
      setData(r.data);
      setError(null);
    } else if (r.error) setError(r.error);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  const retry = async (id: string) => {
    setRetrying(id);
    const r = await callApi(`/api/platform/queue/jobs/${id}/retry`, { method: "POST", body: "{}" });
    setRetrying(null);
    if (r.error) setError(r.error);
    await refresh();
  };

  return (
    <div className="space-y-8">
      {error && (
        <p className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Running now" value={data.counts.running} />
        <StatCard label="Due, waiting for the worker" value={data.counts.due} />
        <StatCard label="Scheduled for later" value={data.counts.scheduled} />
        <StatCard label="Generation slots in use" value={`${data.slots.inUse} of ${data.slots.cap}`} />
        <StatCard label="Failed in the last day" value={data.counts.deadDay} />
      </div>
      <p className="-mt-5 text-xs text-muted">Updated {relative(data.at, now)} · refreshes every 10 seconds.</p>

      <section aria-labelledby="gens">
        <SectionTitle id="gens">Generations in progress</SectionTitle>
        {data.generations.length === 0 ? (
          <EmptyState title="Nothing is being generated right now" />
        ) : (
          <Table head={["Organisation", "Model", "Kind", "Stage", "Requested"]}>
            {data.generations.map((g) => (
              <tr key={g.id}>
                <td className={td}>{g.org ?? "—"}</td>
                <td className={td}>{g.model}</td>
                <td className={td}>{g.media}</td>
                <td className={td}>
                  <Badge tone={STAGE[g.stage]?.tone}>{STAGE[g.stage]?.label ?? g.stage}</Badge>
                </td>
                <td className={td} title={timeFmt.format(new Date(g.since))}>
                  {relative(g.since, now)}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="slots">
        <SectionTitle id="slots">Model slots</SectionTitle>
        <p className="mb-3 text-sm text-muted">
          How many generations each model renders at once. A generation that finds its model full waits in the queue and starts when a slot frees up; people see “In the queue”.
        </p>
        <Table head={["Model", "In use", "Slots"]}>
          {data.models.map((m) => (
            <tr key={m.key}>
              <td className={td}>
                {m.label} <span className="text-xs text-muted">({m.key})</span>
              </td>
              <td className={td}>
                <span className={m.inUse >= m.cap ? "font-semibold text-warning" : ""}>{m.inUse}</span>
              </td>
              <td className={td}>{m.cap}</td>
            </tr>
          ))}
        </Table>
        <LimitsForm limits={data.limits} models={data.models} onSaved={refresh} />
      </section>

      <section aria-labelledby="running">
        <SectionTitle id="running">Running tasks</SectionTitle>
        {data.running.length === 0 ? (
          <EmptyState title="The worker is idle" />
        ) : (
          <Table head={["Task", "Organisation", "Started", "Attempt"]}>
            {data.running.map((j) => (
              <tr key={j.id}>
                <td className={td}>{j.label}</td>
                <td className={td}>{j.org ?? "Platform"}</td>
                <td className={td}>{relative(j.since, now)}</td>
                <td className={td}>{j.attempt}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="waiting">
        <SectionTitle id="waiting">Waiting and scheduled</SectionTitle>
        {data.waiting.length === 0 ? (
          <EmptyState title="Nothing is waiting" />
        ) : (
          <Table head={["Task", "Organisation", "Runs", "Attempt", "Note"]}>
            {data.waiting.map((j) => (
              <tr key={j.id}>
                <td className={td}>{j.label}</td>
                <td className={td}>{j.org ?? "Platform"}</td>
                <td className={td} title={timeFmt.format(new Date(j.runAt))}>
                  {new Date(j.runAt).getTime() <= now ? "Now" : relative(j.runAt, now)}
                </td>
                <td className={td}>{j.attempt}</td>
                <td className={`${td} max-w-[320px] text-xs text-muted`}>{j.note ?? ""}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="autopilot">
        <SectionTitle id="autopilot">Autopilot schedule</SectionTitle>
        {data.autopilots.length === 0 ? (
          <EmptyState title="No Autopilot runs are scheduled" />
        ) : (
          <Table head={["Autopilot", "Organisation", "Next run"]}>
            {data.autopilots.map((a) => (
              <tr key={a.id}>
                <td className={td}>
                  {a.name}
                  {a.paused ? <span className="ml-2 text-xs text-warning">{a.paused}</span> : null}
                </td>
                <td className={td}>{a.org ?? "—"}</td>
                <td className={td}>
                  {timeFmt.format(new Date(a.nextRunAt))} <span className="text-xs text-muted">({relative(a.nextRunAt, now)})</span>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="dead">
        <SectionTitle id="dead">Failed tasks</SectionTitle>
        <p className="mb-3 text-sm text-muted">Tasks that ran out of attempts. Generations that fail are refunded automatically; retry only after fixing the cause.</p>
        {data.dead.length === 0 ? (
          <EmptyState title="No failed tasks" />
        ) : (
          <Table head={["Task", "Organisation", "Failed", "Reason", ""]}>
            {data.dead.map((j) => (
              <tr key={j.id}>
                <td className={td}>{j.label}</td>
                <td className={td}>{j.org ?? "Platform"}</td>
                <td className={td}>{relative(j.at, now)}</td>
                <td className={`${td} max-w-[360px] break-words text-xs text-muted`}>{j.error ?? ""}</td>
                <td className={td}>
                  <button type="button" className="btn-quiet min-h-[32px] px-3 text-xs" disabled={retrying !== null} onClick={() => void retry(j.id)}>
                    {retrying === j.id ? <LoaderIcon className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Retry
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </div>
  );
}

function LimitsForm({ limits, models, onSaved }: { limits: QueueOverview["limits"]; models: QueueOverview["models"]; onSaved: () => Promise<void> }) {
  const [maxRunning, setMaxRunning] = useState(String(limits.maxRunning));
  const [defaultPerModel, setDefaultPerModel] = useState(String(limits.defaultPerModel));
  const [perModel, setPerModel] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(limits.perModel).map(([k, v]) => [k, String(v)])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const body = {
      maxRunning: Number(maxRunning),
      defaultPerModel: Number(defaultPerModel),
      perModel: Object.fromEntries(Object.entries(perModel).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)])),
    };
    const r = await callApi("/api/platform/queue/limits", { method: "PUT", body: JSON.stringify(body) });
    setBusy(false);
    if (r.error) setMessage({ ok: false, text: r.error });
    else {
      setMessage({ ok: true, text: "Saved. New generations use these limits within 10 seconds." });
      await onSaved();
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="card mt-4 space-y-4 p-4" aria-label="Generation limits">
      <p className="text-sm font-medium text-ink">Limits</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="label">At once across all models</span>
          <input className="input" type="number" min={1} max={200} value={maxRunning} onChange={(e) => setMaxRunning(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="label">At once per model (default)</span>
          <input className="input" type="number" min={1} max={100} value={defaultPerModel} onChange={(e) => setDefaultPerModel(e.target.value)} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {models.map((m) => (
          <label key={m.key} className="text-sm">
            <span className="label">{m.label}</span>
            <input className="input" type="number" min={1} max={100} placeholder={`Default (${defaultPerModel})`} value={perModel[m.key] ?? ""} onChange={(e) => setPerModel((p) => ({ ...p, [m.key]: e.target.value }))} />
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">Keep these at or below what your Higgsfield plan allows at once; extra requests only wait in the queue. Each plan also limits how many one organisation runs together.</p>
      {message && (
        <p className={message.ok ? "text-sm text-success" : "text-sm text-danger"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
      <button type="submit" className="btn-primary" disabled={busy}>
        {busy && <LoaderIcon className="h-4 w-4 animate-spin" />} Save limits
      </button>
    </form>
  );
}
