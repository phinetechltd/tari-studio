import { handler, parseBody } from "@/lib/api";
import { z } from "zod";

import { archiveStory, getStory, renameStory } from "@/server/stories";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params }) => ({ story: await getStory(principal, params.id) }));

const Rename = z.object({ title: z.string().trim().min(2).max(120) });

export const PATCH = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const { title } = await parseBody(request, Rename);
  return { story: await renameStory(principal, params.id, title) };
});

/** Archives the story; its Studio project and clips stay in the library. */
export const DELETE = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  await archiveStory(principal, params.id, request);
  return { archived: true };
});
