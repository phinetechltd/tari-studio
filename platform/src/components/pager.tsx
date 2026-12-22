"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { pageWindow } from "@/lib/pagination";

/**
 * Page buttons for lists that load in the browser (the Library, the inbox). Same look
 * as <Pagination>, which is the server-rendered version with links.
 */
export function Pager(props: { page: number; pages: number; total: number; pageSize: number; onPage: (page: number) => void; noun?: [string, string]; disabled?: boolean }) {
  const { page, pages, total, pageSize, onPage } = props;
  if (pages <= 1) return null;
  const [one, many] = props.noun ?? ["item", "items"];
  const first = Math.min(total, (page - 1) * pageSize + 1);
  const last = Math.min(total, page * pageSize);
  const step = "inline-flex h-9 min-w-[36px] items-center justify-center rounded-full px-2 text-sm";

  return (
    <nav aria-label={`Pages of ${many}`} className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <p aria-live="polite">{`Showing ${first.toLocaleString("en-KE")}–${last.toLocaleString("en-KE")} of ${total.toLocaleString("en-KE")} ${total === 1 ? one : many}`}</p>
      <ul className="flex items-center gap-1">
        <li>
          <button type="button" className="btn-quiet min-h-[36px] px-3" disabled={props.disabled || page <= 1} onClick={() => onPage(page - 1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
          </button>
        </li>
        {pageWindow(page, pages).map((p, i) =>
          p === "gap" ? (
            <li key={`gap-${i}`} className="hidden px-1 sm:block" aria-hidden>
              …
            </li>
          ) : (
            <li key={p} className="hidden sm:block">
              <button
                type="button"
                aria-current={p === page ? "page" : undefined}
                aria-label={`Page ${p}`}
                disabled={props.disabled}
                onClick={() => p !== page && onPage(p)}
                className={p === page ? `${step} bg-primary/15 font-semibold text-ink ring-1 ring-primary/40` : `${step} hover:bg-wash/[0.06] hover:text-ink`}
              >
                {p}
              </button>
            </li>
          ),
        )}
        <li className="px-2 sm:hidden">
          {page} / {pages}
        </li>
        <li>
          <button type="button" className="btn-quiet min-h-[36px] px-3" disabled={props.disabled || page >= pages} onClick={() => onPage(page + 1)}>
            Next <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </li>
      </ul>
    </nav>
  );
}
