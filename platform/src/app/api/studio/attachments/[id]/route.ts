import { handler } from "@/lib/api";
import { orgIdOf } from "@/lib/tenant";
import { serveFile } from "@/server/storage";
import { attachmentFile, removeAttachment } from "@/server/studio-attachments";

export const dynamic = "force-dynamic";

/** An attached file, for the composer's preview (the team's own files only). */
export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const a = await attachmentFile(orgIdOf(principal), params.id);
  return serveFile(a.storageKey, request);
});

/** Takes a file off the next message (it stays with anything already made from it). */
export const DELETE = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params }) => {
  await removeAttachment(orgIdOf(principal), params.id);
  return { removed: true };
});
