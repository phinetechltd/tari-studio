import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { StoryRoom } from "@/components/stories/story-room";
import { ApiError } from "@/lib/api";
import { can } from "@/lib/rbac";
import { requirePermission } from "@/lib/session";
import { getStory } from "@/server/stories";

export const metadata: Metadata = { title: "Story" };
export const dynamic = "force-dynamic";

/** One story: its directions while choosing, then the storybook and scene production. */
export default async function StoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { principal } = await requirePermission("ai:generate");
  const { id } = await params;
  let story;
  try {
    story = await getStory(principal, id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  return <StoryRoom initial={story} canSaveCharacters={can(principal, "character:write")} />;
}
