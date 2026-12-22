import { handler } from "@/lib/api";
import { redoDirections } from "@/server/stories";

export const dynamic = "force-dynamic";

/** Fresh directions, optionally with a changed idea, genres, structure, techniques or controls. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const body = await request.json().catch(() => ({}));
  return { story: await redoDirections(principal, params.id, body, request) };
});
