import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { pageHref, pageWindow } from "@/lib/pagination";

/**
 * Page links under a long list: "Showing 26–50 of 116 posts", Previous, numbers, Next.
 * Server-safe (plain links), so it works without JavaScript and keeps every filter in
 * the address. Renders nothing when everything fits on one page.
 */
export function Pagination(props: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  basePath: string;
  params?: Record<string, string | null | undefined>;
  /** The search param holding the page number, when a screen has more than one paged list */
  param?: string;
  /** Singular and plural, e.g. ["post", "posts"] */
  noun?: [string, string];
  className?: string;
}) {
  const { page, pages, total, pageSize, basePath } = props;
  if (pages <= 1) return null;
  const params = props.params ?? {};
  const [one, many] = props.noun ?? ["item", "items"];
  const first = Math.min(total, (page - 1) * pageSize + 1);
  const last = Math.min(total, page * pageSize);
  const link = (p: number) => pageHref(basePath, params, p, props.param);
  const step = "inline-flex h-9 min-w-[36px] items-center justify-center rounded-full px-2 text-sm";

  return (
    <nav aria-label={`Pages of ${many}`} className={`mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-muted ${props.className ?? ""}`}>
      <p>
        {first > last ? `Page ${page} of ${pages}` : `Showing ${first.toLocaleString("en-KE")}–${last.toLocaleString("en-KE")} of ${total.toLocaleString("en-KE")} ${total === 1 ? one : many}`}
      </p>
      <ul className="flex items-center gap-1">
        <li>
          {page > 1 ? (
            <Link href={link(page - 1)} rel="prev" className="btn-quiet min-h-[36px] px-3">
              <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
            </Link>
          ) : (
            <span className="btn-quiet pointer-events-none min-h-[36px] px-3 opacity-40" aria-disabled>
              <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
            </span>
          )}
        </li>
        {pageWindow(page, pages).map((p, i) =>
          p === "gap" ? (
            <li key={`gap-${i}`} className="hidden px-1 sm:block" aria-hidden>
              …
            </li>
          ) : (
            <li key={p} className="hidden sm:block">
              {p === page ? (
                <span aria-current="page" className={`${step} bg-primary/15 font-semibold text-ink ring-1 ring-primary/40`}>
                  {p}
                </span>
              ) : (
                <Link href={link(p)} className={`${step} hover:bg-wash/[0.06] hover:text-ink`} aria-label={`Page ${p}`}>
                  {p}
                </Link>
              )}
            </li>
          ),
        )}
        <li className="px-2 sm:hidden">
          {page} / {pages}
        </li>
        <li>
          {page < pages ? (
            <Link href={link(page + 1)} rel="next" className="btn-quiet min-h-[36px] px-3">
              Next <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : (
            <span className="btn-quiet pointer-events-none min-h-[36px] px-3 opacity-40" aria-disabled>
              Next <ChevronRight className="h-4 w-4" aria-hidden />
            </span>
          )}
        </li>
      </ul>
    </nav>
  );
}
