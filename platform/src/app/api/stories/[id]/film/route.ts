import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { requestFilm } from "@/server/film";
import { getStory } from "@/server/stories";

export const dynamic = "force-dynamic";

const Body = z.object({ burnCaptions: z.boolean().default(false) });

/** Joins the story's scene clips into one film (in the worker; the page polls). Costs no credits. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const { burnCaptions } = await parseBody(request, Body);
  await requestFilm(principal, params.id, { burnCaptions }, request);
  return { story: await getStory(principal, params.id) };
});
