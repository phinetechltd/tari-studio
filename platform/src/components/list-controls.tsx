"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

import { isNarrowed, listHref, listParams, type ListQuery, type ListSpec } from "@/lib/list-query";

/**
 * The one bar above every list: search, sort, filter chips, and "3 of 40 stories · Clear".
 * Everything lives in the address (src/lib/list-query.ts), so a filtered list can be shared,
 * reloaded, paged and opened by the assistant. Works without JavaScript too: the search and
 * sort are a plain GET form.
 */
export function ListControls(props: {
  spec: ListSpec;
  query: ListQuery;
  basePath: string;
  /** How many match now, and how many there are with no search or filter (for "3 of 40") */
  shown: number;
  total?: number;
  /** Params of the screen that are not part of the list's spec (a tab, say), kept in every link */
  keep?: Record<string, string | undefined>;
}) {
  const { spec, query, basePath } = props;
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const keep = props.keep ?? {};
  const params = listParams(spec, query, keep);
  const narrowed = isNarrowed(query);
  const [one, many] = spec.noun;

  const go = () => {
    const el = form.current;
    if (!el) return;
    const data = new FormData(el);
    const change: Record<string, string | undefined> = {};
    for (const [k, v] of data.entries()) change[k] = String(v).trim() || undefined;
    if (change.sort === (spec.defaultSort ?? spec.sorts[0]?.key)) change.sort = undefined;
    router.push(listHref(basePath, params, change));
  };

  const chip = (active: boolean) =>
    `inline-flex min-h-[36px] items-center rounded-full border px-3 py-1.5 text-sm ${active ? "border-primary bg-primary/10 text-primary" : "border-line bg-raised text-muted hover:text-ink"}`;

  return (
    <div className="mb-4 space-y-3">
      <form
        ref={form}
        action={basePath}
        method="get"
        role="search"
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        {Object.entries(params)
          .filter(([k, v]) => v && k !== "q" && k !== "sort")
          .map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        {spec.search ? (
          <label className="relative flex-1">
            <span className="sr-only">Search {many}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
            <input type="search" name="q" defaultValue={query.q} maxLength={80} placeholder={`Search ${many}`} className="input min-h-[40px] w-full pl-9" />
          </label>
        ) : null}
        {spec.sorts.length > 1 ? (
          <label className="flex items-center gap-2 text-sm text-muted">
            <span className="shrink-0">Sort by</span>
            <select name="sort" defaultValue={query.sort} className="input min-h-[40px] w-full sm:w-auto" onChange={go}>
              {spec.sorts.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <noscript>
          <button type="submit" className="btn-quiet min-h-[40px]">
            Apply
          </button>
        </noscript>
      </form>

      {(spec.filters ?? []).map((f) => (
        <nav key={f.param} aria-label={`Filter by ${f.label.toLowerCase()}`} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Link href={listHref(basePath, params, { [f.param]: undefined })} className={chip(!query.filters[f.param])} aria-current={!query.filters[f.param] ? "true" : undefined}>
            {f.allLabel ?? "All"}
          </Link>
          {f.choices.map((c) => {
            const active = query.filters[f.param] === c.value;
            return (
              <Link key={c.value} href={listHref(basePath, params, { [f.param]: active ? undefined : c.value })} className={`${chip(active)} shrink-0`} aria-current={active ? "true" : undefined}>
                {c.label}
              </Link>
            );
          })}
        </nav>
      ))}

      {narrowed ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted" aria-live="polite">
          <span>
            {props.total === undefined
              ? `${props.shown.toLocaleString("en-KE")} ${props.shown === 1 ? one : many}`
              : `${props.shown.toLocaleString("en-KE")} of ${props.total.toLocaleString("en-KE")} ${props.total === 1 ? one : many}`}
          </span>
          <span aria-hidden>·</span>
          <Link href={listHref(basePath, keep)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <X className="h-3.5 w-3.5" aria-hidden /> Clear
          </Link>
        </p>
      ) : null}
    </div>
  );
}

/** What to say when a search or filter matches nothing, with the way back to everything. */
export function NothingMatches(props: { basePath: string; noun: string; keep?: Record<string, string | undefined> }) {
  return (
    <div className="card p-8 text-center">
      <p className="font-semibold text-ink">Nothing matches these filters</p>
      <p className="mt-1 text-sm text-muted">
        <Link href={listHref(props.basePath, props.keep ?? {})} className="font-medium text-primary hover:underline">
          Show all {props.noun}
        </Link>
      </p>
    </div>
  );
}
