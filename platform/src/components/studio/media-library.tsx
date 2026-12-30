"use client";

import { Clapperboard, Download, ImageIcon, LoaderIcon, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { callApi } from "@/components/landing/order-events";
import { Pager } from "@/components/pager";
import { cn } from "@/lib/utils";

import type { AssetView } from "./types";

type Filter = "ALL" | "VIDEO" | "IMAGE";

const PAGE_SIZE = 48;

/** One page of the library from the API, with its total (the envelope's meta). */
async function fetchPage(f: Filter, query: string, page: number): Promise<{ items?: AssetView[]; total?: number; pages?: number; error?: string }> {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), page: String(page) });
  if (f !== "ALL") params.set("mediaType", f);
  if (query) params.set("q", query);
  try {
    const res = await fetch(`/api/content/assets?${params}`, { cache: "no-store", credentials: "same-origin" });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: AssetView[]; meta?: { total?: number; pages?: number }; error?: { message?: string } } | null;
    if (res.ok && body?.ok) return { items: body.data ?? [], total: body.meta?.total, pages: body.meta?.pages };
    return { error: body?.error?.message ?? "Could not load the library." };
  } catch {
    return { error: "No connection. Check your internet and try again." };
  }
}

/** Every generated image and video in the organisation, newest first. */
export function MediaLibrary({ initial, initialTotal }: { initial: AssetView[]; initialTotal: number }) {
  const [items, setItems] = useState(initial);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(initialTotal);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [filter, setFilter] = useState<Filter>("ALL");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Files the browser could not open: their cards leave the grid rather than show a broken picture.
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const markBroken = (id: string) => setBroken((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  const shown = items.filter((a) => a.status !== "FAILED" && !broken.has(a.id));

  const load = useCallback(async (f: Filter, query: string, p: number) => {
    setLoading(true);
    const r = await fetchPage(f, query, p);
    setLoading(false);
    if (r.error) {
      setError(r.error);
      return;
    }
    setError(null);
    setItems(r.items!);
    if (typeof r.total === "number") setTotal(r.total);
  }, []);

  // A new filter or search starts again at page 1.
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      void load(filter, q.trim(), 1);
    }, 250);
    return () => clearTimeout(t);
  }, [filter, q, load]);

  // Keep running generations fresh.
  useEffect(() => {
    if (!items.some((a) => a.status === "GENERATING")) return;
    const t = setInterval(() => {
      if (!document.hidden) void load(filter, q.trim(), page);
    }, 8000);
    return () => clearInterval(t);
  }, [items, filter, q, page, load]);

  const goTo = (p: number) => {
    setPage(p);
    void load(filter, q.trim(), p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (id: string) => {
    setConfirmId(null);
    const r = await callApi<{ archived: boolean; reason?: string }>(`/api/content/assets/${id}`, { method: "DELETE" });
    if (r.error) setError(r.error);
    else if (!r.data!.archived) setError(r.data!.reason ?? "Could not remove it yet.");
    else {
      setItems((prev) => prev.filter((a) => a.id !== id));
      setTotal((n) => Math.max(0, n - 1));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-raised p-0.5 text-sm shadow-sm ring-1 ring-line" role="group" aria-label="Filter by type">
          {(["ALL", "VIDEO", "IMAGE"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn("min-h-[36px] rounded-md px-3", filter === f ? "bg-primary text-onprimary" : "text-muted hover:text-ink")}
            >
              {f === "ALL" ? "All" : f === "VIDEO" ? "Videos" : "Images"}
            </button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <label className="sr-only" htmlFor="lib-search">Search prompts</label>
          <input id="lib-search" className="input pl-9" placeholder="Search prompts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {loading && <LoaderIcon className="h-4 w-4 animate-spin text-muted" aria-label="Loading" />}
      </div>

      {error && <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">{error}</p>}

      {shown.length === 0 ? (
        <div className="rounded-card border border-dashed border-line px-6 py-12 text-center">
          <p className="font-medium text-ink">Nothing here yet</p>
          <p className="mt-1 text-sm text-muted">
            Generations from the <Link href="/content" className="text-primary underline">Video Studio</Link> appear here.
          </p>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((a) => (
            <li key={a.id} className="card overflow-hidden">
              <Link href={`/content/assets/${a.id}`} className="block bg-neutral-950">
                {a.status === "READY" && a.fileUrl ? (
                  a.mediaType === "VIDEO" ? (
                    <video src={a.fileUrl} muted playsInline preload="metadata" className="aspect-video w-full object-cover" onError={() => markBroken(a.id)} />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.fileUrl} alt={a.prompt} loading="lazy" className="aspect-video w-full object-cover" onError={() => markBroken(a.id)} />
                  )
                ) : (
                  <div className="flex aspect-video items-center justify-center text-sm text-ink/60">
                    <span className="inline-flex items-center gap-2"><LoaderIcon className="h-4 w-4 animate-spin" /> Generating…</span>
                  </div>
                )}
              </Link>
              <div className="p-3">
                <p className="line-clamp-2 text-sm text-ink">{a.prompt}</p>
                <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                  {a.mediaType === "VIDEO" ? <Clapperboard className="h-3.5 w-3.5" /> : <ImageIcon className="h-3.5 w-3.5" />}
                  <span>
                    {a.mediaType === "VIDEO" ? `${a.durationSeconds ?? "?"} s` : "Image"}
                    {a.aspectRatio ? ` · ${a.aspectRatio}` : ""} · {new Date(a.createdAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}
                  </span>
                  <span className="ml-auto flex items-center gap-1">
                    {a.status === "READY" && a.fileUrl && (
                      <a href={`${a.fileUrl}?download=1`} className="rounded-md p-2 hover:bg-surface hover:text-ink" aria-label="Download">
                        <Download className="h-4 w-4" />
                      </a>
                    )}
                    {a.status !== "GENERATING" && (
                      <button type="button" className="rounded-md p-2 hover:bg-surface hover:text-danger" aria-label="Remove from library" onClick={() => setConfirmId(a.id)}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </span>
                </div>
                {confirmId === a.id && (
                  <div role="alertdialog" aria-label="Remove from library" className="mt-3 rounded-lg border border-line bg-surface p-3 text-xs">
                    <p className="text-ink">Remove from the library? It stays in the token history.</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="btn-primary min-h-[32px] px-3 text-xs" onClick={() => void remove(a.id)}>Remove</button>
                      <button type="button" className="btn-quiet min-h-[32px] px-3 text-xs" onClick={() => setConfirmId(null)}>Keep</button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} pages={pages} total={total} pageSize={PAGE_SIZE} onPage={goTo} disabled={loading} noun={["item", "items"]} />
    </div>
  );
}
