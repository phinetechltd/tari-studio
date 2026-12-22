import { handler, parseBody } from "@/lib/api";
import { z } from "zod";

import { saveStoryCharacter } from "@/server/stories";

export const dynamic = "force-dynamic";

const Body = z.object({ index: z.coerce.number().int().min(0).max(9) });

/** Keeps one of the story's characters in the team's character library. */
export const POST = handler<{ id: string }>({ permission: "character:write" }, async ({ principal, params, request }) => {
  const { index } = await parseBody(request, Body);
  return { character: await saveStoryCharacter(principal, params.id, index, request) };
});
