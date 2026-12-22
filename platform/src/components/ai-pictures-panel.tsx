"use client";

import { Check, LoaderIcon, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { callApi } from "@/components/landing/order-events";
import { ASPECT_RATIOS } from "@/lib/generation-models";
import { LANGUAGES } from "@/lib/prompt-recipes";

interface Quote {
  count: number;
  asked: number;
  mode: string;
  model: { key: string; label: string };
  creditsEach: number;
  credits: number;
  value: string;
  balance: number;
  unmetered: boolean;
  enough: boolean;
  references: number;
  notes: string[];
}

interface Job {
  id: string;
  status: string;
  error: string | null;
  fileUrl: string | null;
  createdAt: string;
}

const SHAPES: Record<string, string> = { "1:1": "Square", "3:4": "Portrait 3:4", "9:16": "Tall 9:16", "4:3": "Landscape 4:3", "16:9": "Wide 16:9" };

/**
 * "Create image" for a character, a template or a brand: describe, see the cost,
 * accept or cancel. Nothing is charged until Accept. Finished pictures are added
 * to the character's or template's pictures by the server; this panel follows
 * them and refreshes the page when they land.
 */
export function AiPicturesPanel({
  endpoint,
  kind,
  hasPictures,
  room,
  placeholder,
}: {
  /** e.g. /api/characters/{id}/ai-pictures */
  endpoint: string;
  kind: "character" | "template" | "brand";
  /** Whether there are pictures to keep the look of */
  hasPictures: boolean;
  /** Pictures that still fit */
  room: number;
  placeholder: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(1);
  const [shape, setShape] = useState<string>(kind === "character" ? "3:4" : "1:1");
  const [useCurrent, setUseCurrent] = useState(true);
  const [language, setLanguage] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState<"quote" | "make" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const watching = useRef<Set<string>>(new Set());

  const body = (confirm: boolean) =>
    JSON.stringify({ prompt, count, aspectRatio: shape, useCurrent: hasPictures && useCurrent, language: language || null, confirm, ...(confirm && quote ? { modelKey: quote.model.key } : {}) });

  async function getQuote() {
    setBusy("quote");
    setError(null);
    const res = await callApi<{ quote: Quote }>(endpoint, { method: "POST", body: body(false) });
    setBusy(null);
    if (res.error) setError(res.error);
    else setQuote(res.data!.quote);
  }

  async function accept() {
    setBusy("make");
    setError(null);
    const res = await callApi<{ quote: Quote; assets: Job[] }>(endpoint, { method: "POST", body: body(true) });
    setBusy(null);
    if (res.error) {
      setError(res.error);
      return;
    }
    for (const a of res.data!.assets) watching.current.add(a.id);
    setJobs((j) => [...res.data!.assets, ...j]);
    setQuote(null);
    setPrompt("");
  }

  const poll = useCallback(async () => {
    const res = await callApi<Job[]>(endpoint);
    if (!res.data) return;
    const mine = res.data.filter((j) => watching.current.has(j.id));
    setJobs(mine);
    // A finished picture is already on the character or template: show it.
    if (mine.some((j) => j.status !== "GENERATING")) router.refresh();
    for (const j of mine) if (j.status !== "GENERATING") watching.current.delete(j.id);
  }, [endpoint, router]);

  const pending = jobs.some((j) => j.status === "GENERATING");
  useEffect(() => {
    if (!pending) return;
    const t = window.setInterval(() => void poll(), 5000);
    return () => window.clearInterval(t);
  }, [pending, poll]);

  if (!open) {
    return (
      <button type="button" className="btn-quiet" onClick={() => setOpen(true)} disabled={room <= 0} title={room <= 0 ? "Remove a picture to make room" : undefined}>
        <Sparkles className="h-4 w-4" />
        Create image
      </button>
    );
  }

  return (
    <section className="rounded-xl border border-line bg-surface/40 p-4" aria-label="Create image">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="font-medium text-ink">Create image</p>
          <p className="text-xs text-muted">You see the cost before anything is made. Finished pictures are added here.</p>
        </div>
        <button type="button" className="rounded-lg p-1 text-muted hover:text-ink" aria-label="Close" onClick={() => setOpen(false)}>
          <X className="h-4 w-4" />
        </button>
      </div>

      {!quote ? (
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor={`${kind}-ai-prompt`}>What should the picture show?</label>
            <textarea id={`${kind}-ai-prompt`} className="input min-h-[80px] py-2" value={prompt} maxLength={1000} placeholder={placeholder} onChange={(e) => setPrompt(e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor={`${kind}-ai-count`}>How many</label>
              <select id={`${kind}-ai-count`} className="input" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {[1, 2, 3, 4].filter((n) => n <= Math.max(1, room)).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor={`${kind}-ai-shape`}>Shape</label>
              <select id={`${kind}-ai-shape`} className="input" value={shape} onChange={(e) => setShape(e.target.value)}>
                {ASPECT_RATIOS.map((a) => (
                  <option key={a} value={a}>
                    {SHAPES[a] ?? a}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor={`${kind}-ai-lang`}>Words in the picture</label>
              <select id={`${kind}-ai-lang`} className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="">No preference</option>
                {LANGUAGES.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {hasPictures && (
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" className="mt-1" checked={useCurrent} onChange={(e) => setUseCurrent(e.target.checked)} />
              <span>
                {kind === "character"
                  ? "Keep this character's look (the current pictures guide the new ones)"
                  : kind === "brand"
                    ? "Use your logo and brand pictures as a guide"
                    : "Use the current pictures as a style guide"}
              </span>
            </label>
          )}
          <button type="button" className="btn-primary" disabled={busy !== null || prompt.trim().length < 3} onClick={() => void getQuote()}>
            {busy === "quote" && <LoaderIcon className="h-4 w-4 animate-spin" />}
            See the cost
          </button>
        </div>
      ) : (
        <div className="space-y-3" role="group" aria-label="Cost">
          <div className="rounded-lg border border-line p-3 text-sm">
            <p className="text-ink">
              {quote.count} picture{quote.count === 1 ? "" : "s"} with {quote.model.label}
              {quote.references ? `, guided by ${quote.references} current picture${quote.references === 1 ? "" : "s"}` : ""}.
            </p>
            <p className="mt-1 text-lg font-semibold text-ink">
              {quote.unmetered ? "No credits charged (internal plan)" : `${quote.credits} credits`}
              {!quote.unmetered && <span className="ml-2 text-sm font-normal text-muted">({quote.value} at the pay-as-you-go rate)</span>}
            </p>
            {!quote.unmetered && <p className="text-xs text-muted">You have {quote.balance} credits.</p>}
            {quote.notes.map((n) => (
              <p key={n} className="mt-1 text-xs text-muted">
                {n}
              </p>
            ))}
            {!quote.enough && <p className="mt-2 text-sm text-danger">Not enough credits. Top up from Billing, then try again.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy !== null || !quote.enough} onClick={() => void accept()}>
              {busy === "make" ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Accept and make
            </button>
            <button type="button" className="btn-quiet" disabled={busy !== null} onClick={() => setQuote(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

      {jobs.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm" aria-live="polite">
          {jobs.map((j) => (
            <li key={j.id} className="flex items-center gap-2">
              {j.status === "GENERATING" ? <LoaderIcon className="h-4 w-4 animate-spin text-muted" /> : j.status === "READY" ? <Check className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-danger" />}
              <span className={j.status === "FAILED" ? "text-danger" : "text-ink"}>
                {j.status === "GENERATING" ? "Making a picture… this takes about a minute." : j.status === "READY" ? "Added." : `Not made: ${j.error ?? "the model did not finish"}. Credits were returned.`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
