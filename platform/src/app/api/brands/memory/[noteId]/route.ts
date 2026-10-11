import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { deleteMemoryNote, updateMemoryNote } from "@/server/brand-memory";

export const dynamic = "force-dynamic";

const edit = z.object({ text: z.string().max(400) });

/** Rewords a note; a learned note becomes the team's own. */
export const PATCH = handler<{ noteId: string }>({ permission: "brand:write" }, async ({ principal, request, params }) => {
  const { text } = await parseBody(request, edit);
  return updateMemoryNote(principal, params.noteId, text);
});

export const DELETE = handler<{ noteId: string }>({ permission: "brand:write" }, async ({ principal, params }) => {
  await deleteMemoryNote(principal, params.noteId);
  return { deleted: true };
});
