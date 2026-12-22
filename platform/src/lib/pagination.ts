/**
 * Paging for long lists. Pages read `?page=` from the address, ask the database for one
 * page (skip/take) plus a count, and render <Pagination> (src/components/pagination.tsx).
 * Filters stay in the address, so moving between pages keeps them.
 */

export const DEFAULT_PAGE_SIZE = 25;
/** No address can ask for more than this many pages' worth of skipping (keeps OFFSET bounded). */
const MAX_PAGE = 10_000;

export interface PageRequest {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

/** `?page=` from a search param (anything invalid is page 1). */
export function pageRequest(raw: string | string[] | number | null | undefined, pageSize: number = DEFAULT_PAGE_SIZE): PageRequest {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = Math.floor(Number(value));
  const page = Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_PAGE) : 1;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export function paged<T>(items: T[], total: number, req: PageRequest): Paged<T> {
  return { items, total, page: req.page, pageSize: req.pageSize, pages: Math.max(1, Math.ceil(total / req.pageSize)) };
}

/** The page numbers to show, with gaps: 1 … 4 5 6 … 12. */
export function pageWindow(page: number, pages: number, around = 1): Array<number | "gap"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | "gap"> = [1];
  const from = Math.max(2, page - around);
  const to = Math.min(pages - 1, page + around);
  if (from > 2) out.push("gap");
  for (let p = from; p <= to; p++) out.push(p);
  if (to < pages - 1) out.push("gap");
  out.push(pages);
  return out;
}

/**
 * The address of a page, keeping the other search params. Page 1 drops the page parameter
 * altogether. `param` names it when a screen has two paged lists ("page", "sharedPage").
 */
export function pageHref(basePath: string, params: Record<string, string | null | undefined>, page: number, param = "page"): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== param) p.set(k, v);
  if (page > 1) p.set(param, String(page));
  const s = p.toString();
  return `${basePath}${s ? `?${s}` : ""}`;
}
