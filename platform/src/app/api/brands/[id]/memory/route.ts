import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { addMemoryNote, forgetMemory, listMemory } from "@/server/brand-memory";

export const dynamic = "force-dynamic";

/** What the Studio keeps in mind for this brand's images and videos. */
export const GET = handler<{ id: string }>({ permission: "brand:read" }, async ({ principal, params }) => {
  return { notes: await listMemory(principal, params.id) };
});

const add = z.object({ text: z.string().max(400) });

/** A note of the team's own, which the Studio never changes. */
export const POST = handler<{ id: string }>({ permission: "brand:write" }, async ({ principal, request, params }) => {
  const { text } = await parseBody(request, add);
  return addMemoryNote(principal, params.id, text);
});

const forget = z.object({ which: z.enum(["LEARNED", "ALL"]) });

/** Forget what was learned, or everything. */
export const DELETE = handler<{ id: string }>({ permission: "brand:write" }, async ({ principal, request, params }) => {
  const { which } = await parseBody(request, forget);
  return { removed: await forgetMemory(principal, params.id, which) };
});
