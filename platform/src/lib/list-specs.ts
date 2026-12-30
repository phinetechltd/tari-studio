import type { ListSpec } from "./list-query";

/**
 * What each list lets people sort and filter by. The pages read their address with these, and
 * the assistant's open_page tool checks its links against them, so both offer the same choices.
 */

/** Story statuses grouped the way people think of them. */
export const STORY_STAGES = {
  writing: ["DIRECTIONS", "DEVELOPING", "IMPORTING"],
  choose: ["CHOOSING"],
  ready: ["READY"],
  failed: ["FAILED"],
} as const;

export const STORY_LIST: ListSpec = {
  noun: ["story", "stories"],
  search: true,
  sorts: [
    { key: "updated", label: "Recently changed" },
    { key: "newest", label: "Newest" },
    { key: "oldest", label: "Oldest" },
    { key: "title", label: "Title A–Z" },
  ],
  filters: [
    {
      param: "stage",
      label: "Stage",
      choices: [
        { value: "ready", label: "Storybook ready" },
        { value: "writing", label: "Being written" },
        { value: "choose", label: "Pick a direction" },
        { value: "failed", label: "Needs a retry" },
      ],
    },
    { param: "show", label: "Show", allLabel: "Active", choices: [{ value: "archived", label: "Archived" }] },
  ],
};

export const CHARACTER_LIST: ListSpec = {
  noun: ["character", "characters"],
  search: true,
  sorts: [
    { key: "updated", label: "Recently changed" },
    { key: "name", label: "Name A–Z" },
    { key: "newest", label: "Newest" },
  ],
  filters: [{ param: "archived", label: "Show", allLabel: "Active", choices: [{ value: "1", label: "Archived" }] }],
};

export const CAMPAIGN_LIST: ListSpec = {
  noun: ["campaign", "campaigns"],
  search: true,
  sorts: [
    { key: "newest", label: "Newest" },
    { key: "oldest", label: "Oldest" },
    { key: "name", label: "Name A–Z" },
    { key: "starts", label: "Start date" },
  ],
  filters: [
    {
      param: "status",
      label: "Status",
      allLabel: "All but archived",
      choices: [
        { value: "ACTIVE", label: "Active" },
        { value: "DRAFT", label: "Draft" },
        { value: "PAUSED", label: "Paused" },
        { value: "COMPLETED", label: "Completed" },
        { value: "ARCHIVED", label: "Archived" },
      ],
    },
  ],
};

export const PROJECT_LIST: ListSpec = {
  noun: ["project", "projects"],
  search: true,
  sorts: [
    { key: "updated", label: "Recently changed" },
    { key: "newest", label: "Newest" },
    { key: "title", label: "Title A–Z" },
  ],
  filters: [{ param: "show", label: "Show", allLabel: "Active", choices: [{ value: "archived", label: "Archived" }] }],
};

/** The order a list is sorted in, as a Prisma orderBy, from a sort key the spec allowed. */
export function orderFor(sort: string, map: Record<string, Record<string, "asc" | "desc">>, fallback: Record<string, "asc" | "desc">): Array<Record<string, "asc" | "desc">> {
  // A tie-break on id keeps pages stable when many rows share a time or title.
  return [map[sort] ?? fallback, { id: "desc" }];
}
