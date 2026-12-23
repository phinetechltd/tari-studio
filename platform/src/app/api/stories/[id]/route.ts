import { handler, parseBody } from "@/lib/api";
import { z } from "zod";

import { PICTURE_STYLES } from "@/lib/narrative";
import { archiveStory, getStory, renameStory, setPictureStyle } from "@/server/stories";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params }) => ({ story: await getStory(principal, params.id) }));

const Change = z.union([z.object({ title: z.string().trim().min(2).max(120) }), z.object({ pictureStyle: z.enum(PICTURE_STYLES) })]);

export const PATCH = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  // A new title, or how the scenes are drawn (film stills or comic panels).
  const change = await parseBody(request, Change);
  if ("pictureStyle" in change) return { story: await setPictureStyle(principal, params.id, change.pictureStyle) };
  return { story: await renameStory(principal, params.id, change.title) };
});

/** Archives the story; its Studio project and clips stay in the library. */
export const DELETE = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  await archiveStory(principal, params.id, request);
  return { archived: true };
});
