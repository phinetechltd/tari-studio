/**
 * Sort, search and filters for a list, read from the address (?sort=&q=&status=...).
 *
 * Every list declares what it allows (ListSpec). Anything else in the address is ignored, so
 * a typed or shared link can never make the database sort or filter on a column the list did
 * not offer, and a value outside a filter's choices falls back to "all". Pure: shared by the
 * pages, the <ListControls> bar, the assistant's open_page tool and the tests.
 */

export interface SortOption {
  key: string;
  label: string;
}

export interface FilterChoice {
  value: string;
  label: string;
}

export interface FilterSpec {
  /** The search param, e.g. "status" */
  param: string;
  /** Read by screen readers and the assistant: "Status" */
  label: string;
  choices: readonly FilterChoice[];
  /** The first chip, shown when no choice is picked ("All" when left out; "Active" beside "Archived") */
  allLabel?: string;
}

export interface ListSpec {
  /** Singular and plural, for "3 of 40 stories" */
  noun: [string, string];
  sorts: readonly SortOption[];
  /** The sort used when the address names none (the first sort when left out) */
  defaultSort?: string;
  filters?: readonly FilterSpec[];
  /** Whether the list has a search box */
  search?: boolean;
}

export interface ListQuery {
  sort: string;
  q: string;
  filters: Record<string, string>;
  page: string | undefined;
}

/** The longest search the address can carry; longer is cut, not refused. */
export const MAX_SEARCH = 80;

type Params = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

export function readListQuery(spec: ListSpec, params: Params): ListQuery {
  const sortKeys = spec.sorts.map((s) => s.key);
  const fallback = spec.defaultSort && sortKeys.includes(spec.defaultSort) ? spec.defaultSort : (sortKeys[0] ?? "");
  const askedSort = first(params.sort);
  const sort = askedSort && sortKeys.includes(askedSort) ? askedSort : fallback;
  const q = spec.search ? (first(params.q) ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH) : "";
  const filters: Record<string, string> = {};
  for (const f of spec.filters ?? []) {
    const v = first(params[f.param]);
    if (v && f.choices.some((c) => c.value === v)) filters[f.param] = v;
  }
  return { sort, q, filters, page: first(params.page) };
}

/** The search params to keep in links (pages, sort, chips): only what the spec allows, defaults left out. */
export function listParams(spec: ListSpec, query: ListQuery, extra: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...extra };
  const defaultSort = spec.defaultSort ?? spec.sorts[0]?.key;
  if (query.sort && query.sort !== defaultSort) out.sort = query.sort;
  if (query.q) out.q = query.q;
  for (const [k, v] of Object.entries(query.filters)) out[k] = v;
  return out;
}

/** The address of the list with some params changed (undefined removes one); the page always resets. */
export function listHref(basePath: string, params: Record<string, string | undefined>, change: Record<string, string | undefined> = {}): string {
  const merged = { ...params, ...change };
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v && k !== "page") p.set(k, v);
  const s = p.toString();
  return `${basePath}${s ? `?${s}` : ""}`;
}

/** Whether anything narrows the list (a search or a filter), for "Nothing matches" vs "Nothing yet". */
export function isNarrowed(query: ListQuery): boolean {
  return Boolean(query.q) || Object.keys(query.filters).length > 0;
}

/**
 * Checks a list address the assistant wants to open against the list's spec: the same rules as
 * readListQuery, returning the cleaned address, or null when it asks for something the list
 * does not offer (so the assistant says so rather than sending a link that silently shows all).
 */
export function cleanListHref(basePath: string, spec: ListSpec, rawQuery: string): string | null {
  const params = new URLSearchParams(rawQuery);
  const allowed = new Set(["sort", "page", ...(spec.search ? ["q"] : []), ...(spec.filters ?? []).map((f) => f.param)]);
  for (const k of params.keys()) if (!allowed.has(k)) return null;
  const asked: Params = Object.fromEntries(params.entries());
  const query = readListQuery(spec, asked);
  if (asked.sort && asked.sort !== query.sort) return null;
  for (const f of spec.filters ?? []) if (asked[f.param] && query.filters[f.param] !== asked[f.param]) return null;
  const href = listHref(basePath, listParams(spec, query));
  const page = Math.floor(Number(asked.page));
  if (!(page > 1)) return href;
  return `${href}${href.includes("?") ? "&" : "?"}page=${Math.min(page, 10_000)}`;
}
