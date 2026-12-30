import { BookOpenText, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Hint } from "@/components/hints/hint";
import { ListControls, NothingMatches } from "@/components/list-controls";
import { Pagination } from "@/components/pagination";
import { ImportStorybook } from "@/components/stories/import-storybook";
import { Badge, EmptyState, PageHeader, timeAgo } from "@/components/ui";
import { byKey, formatOf, GENRES } from "@/lib/narrative";
import { isNarrowed, listParams, readListQuery } from "@/lib/list-query";
import { STORY_LIST } from "@/lib/list-specs";
import { pageRequest } from "@/lib/pagination";
import { requirePermission } from "@/lib/session";
import { listStoriesPage, type StoryStatus } from "@/server/stories";

export const metadata: Metadata = { title: "Stories" };
export const dynamic = "force-dynamic";

const STATUS: Record<StoryStatus, { label: string; tone: "info" | "warning" | "success" | "danger" | "neutral" }> = {
  DIRECTIONS: { label: "Writing directions", tone: "info" },
  CHOOSING: { label: "Pick a direction", tone: "warning" },
  DEVELOPING: { label: "Writing the storybook", tone: "info" },
  IMPORTING: { label: "Reading the storybook", tone: "info" },
  READY: { label: "Storybook ready", tone: "success" },
  FAILED: { label: "Needs a retry", tone: "danger" },
};

/** Story Studio: every story the team is developing, recently changed first; sortable, searchable and paged. */
export default async function StoriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { organizationId } = await requirePermission("ai:generate");
  const query = readListQuery(STORY_LIST, await searchParams);
  const listing = await listStoriesPage(organizationId, query, pageRequest(query.page, 24));
  const stories = listing.items;
  const archived = query.filters.show === "archived";
  const nothingYet = listing.all === 0 && !archived;

  return (
    <>
      <PageHeader
        title="Stories"
        subtitle="Develop an idea into a story, read it as a storybook, then produce it scene by scene."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <ImportStorybook />
            <Link href="/app/stories/new" className="btn-primary">
              <Plus className="h-4 w-4" /> New story
            </Link>
          </div>
        }
      />
      <Hint id="stories.intro" title="Idea, directions, storybook, scenes">
        Describe your idea and pick the kinds of story you like. The writer proposes several directions; you choose one and it becomes a
        storybook with characters, scenes, dialogue and camera notes. Already have a storybook or comic as a PDF? Bring it in: its
        scenes, pictures and characters become a story here, ready to produce. Each scene can then be made into a clip in the Studio, with the
        credits shown before anything is spent.
      </Hint>

      {!nothingYet ? <ListControls spec={STORY_LIST} query={query} basePath="/app/stories" shown={listing.total} total={listing.all} /> : null}

      {nothingYet ? (
        <EmptyState
          icon={<BookOpenText className="h-6 w-6" />}
          title="Tell your first story"
          action={
            <Link href="/app/stories/new" className="btn-primary">
              Start a story
            </Link>
          }
        >
          A comedy skit, a short film, an ad with a twist or an episode of a series. Writing stories uses your plan&apos;s AI writing allowance; credits are spent only when you make a scene into video.
        </EmptyState>
      ) : stories.length === 0 ? (
        isNarrowed(query) ? (
          <NothingMatches basePath="/app/stories" noun="stories" />
        ) : (
          <EmptyState title="Nothing archived">Stories you archive appear here. Archiving hides a story; nothing is deleted.</EmptyState>
        )
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {stories.map((s) => (
            <li key={s.id}>
              <Link href={`/app/stories/${s.id}`} className="card group flex h-full flex-col p-5 transition-colors hover:border-primary/50">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-lg font-bold text-ink group-hover:text-primary">{s.title}</h2>
                  <Badge tone={STATUS[s.status]?.tone ?? "neutral"}>{STATUS[s.status]?.label ?? s.status}</Badge>
                </div>
                <p className="mt-2 line-clamp-3 flex-1 text-sm text-muted">{s.idea}</p>
                <p className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  {s.genres.map((g) => (
                    <span key={g} className="rounded-full border border-line px-2 py-0.5 text-ink/70">
                      {byKey(GENRES, g)?.label ?? g}
                    </span>
                  ))}
                </p>
                <p className="mt-3 text-xs text-muted">
                  {formatOf(s.format).label}
                  {s.scenes ? ` · ${s.scenes} scenes` : ""}
                  {s.brand ? ` · ${s.brand.name}` : ""} · {timeAgo(s.updatedAt)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={listing.page} pages={listing.pages} total={listing.total} pageSize={listing.pageSize} basePath="/app/stories" params={listParams(STORY_LIST, query)} noun={["story", "stories"]} />
    </>
  );
}
