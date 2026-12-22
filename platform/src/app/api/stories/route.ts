import { handler, parseBody } from "@/lib/api";
import { orgIdOf } from "@/lib/tenant";
import { createStory, listStories } from "@/server/stories";

export const dynamic = "force-dynamic";

/** The team's stories, newest first. */
export const GET = handler({ permission: "ai:generate" }, async ({ principal, searchParams }) => ({
  stories: await listStories(orgIdOf(principal), { q: searchParams.get("q")?.trim().slice(0, 100) || undefined }),
}));

/** A new story from an idea: the worker writes the directions, which the page polls for. */
export const POST = handler({ permission: "ai:generate" }, async ({ principal, request }) => {
  const body = await request.json().catch(() => null);
  return { story: await createStory(principal, body, request) };
});
