import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ListControls, NothingMatches } from "@/components/list-controls";
import { Pagination } from "@/components/pagination";
import { EmptyState, PageHeader } from "@/components/ui";
import { isNarrowed, listParams, readListQuery } from "@/lib/list-query";
import { CHARACTER_LIST } from "@/lib/list-specs";
import { pageRequest } from "@/lib/pagination";
import { can } from "@/lib/rbac";
import { requirePermission } from "@/lib/session";
import { listCharactersPage } from "@/server/characters";

export const metadata: Metadata = { title: "Characters" };
export const dynamic = "force-dynamic";

/** The recurring faces of an agency's campaigns: mascots, models, personas. */
export default async function CharactersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { principal, organizationId } = await requirePermission("character:read");
  const query = readListQuery(CHARACTER_LIST, await searchParams);
  const showArchived = query.filters.archived === "1";
  const listing = await listCharactersPage(organizationId, query, pageRequest(query.page, 30));
  const characters = listing.items;
  const canWrite = can(principal, "character:write");

  return (
    <>
      <PageHeader
        title="Characters"
        subtitle="Keep the same faces across campaigns. Add images and a description, then pick the character in the Studio."
        actions={
          canWrite ? (
            <Link href="/app/characters/new" className="btn-primary">
              <Plus className="h-4 w-4" /> New character
            </Link>
          ) : null
        }
      />
      {listing.all > 0 || showArchived ? <ListControls spec={CHARACTER_LIST} query={query} basePath="/app/characters" shown={listing.total} total={listing.all} /> : null}
      {characters.length === 0 && query.q ? (
        <NothingMatches basePath="/app/characters" noun="characters" keep={showArchived ? { archived: "1" } : {}} />
      ) : characters.length === 0 ? (
        <EmptyState
          title={showArchived ? "Nothing archived" : "No characters yet"}
          action={!showArchived && canWrite ? <Link href="/app/characters/new" className="btn-primary">Create your first character</Link> : undefined}
        >
          {showArchived ? "Archived characters appear here." : "A character can be a mascot, a model or a persona. Upload their images or keep one you generated."}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {characters.map((c) => (
            <li key={c.id}>
              <Link href={`/app/characters/${c.id}`} className="card group block overflow-hidden transition-colors hover:border-primary/50">
                <div className="aspect-square overflow-hidden bg-surface">
                  {c.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.cover} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" loading="lazy" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-4xl font-semibold text-primary/50">{c.name.slice(0, 1)}</div>
                  )}
                </div>
                <div className="p-3">
                  <p className="font-semibold text-ink">{c.name}</p>
                  <p className="text-xs text-muted">
                    {c.images.length} image{c.images.length === 1 ? "" : "s"}
                    {c.brandName ? ` · ${c.brandName}` : ""}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={listing.page} pages={listing.pages} total={listing.total} pageSize={listing.pageSize} basePath="/app/characters" params={listParams(CHARACTER_LIST, query)} noun={["character", "characters"]} />
    </>
  );
}
