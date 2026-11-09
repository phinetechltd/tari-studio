import { ApiError, handler } from "@/lib/api";
import { db } from "@/lib/db";
import { orgIdOf } from "@/lib/tenant";
import { serveFile } from "@/server/storage";

export const dynamic = "force-dynamic";

/** The film's captions as a file: ?format=srt (default) or vtt. */
export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request, searchParams }) => {
  const s = await db.story.findFirst({ where: { id: params.id, organizationId: orgIdOf(principal) }, select: { title: true, film: true } });
  const film = s?.film as { captionsKey?: string; vttKey?: string } | null;
  const vtt = searchParams.get("format") === "vtt";
  const key = vtt ? film?.vttKey : film?.captionsKey;
  if (!s || !key) throw new ApiError(404, "NOT_FOUND", "This story has no captions yet. Put the film together first.");
  const name = `${s.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "film"}.${vtt ? "vtt" : "srt"}`;
  return serveFile(key, request, { downloadName: name });
});
