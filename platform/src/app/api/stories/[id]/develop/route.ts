import { handler } from "@/lib/api";
import { chooseDirection } from "@/server/stories";

export const dynamic = "force-dynamic";

/** Develops the chosen direction into the storybook (in the worker; the page polls). */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => {
  const body = await request.json().catch(() => null);
  return { story: await chooseDirection(principal, params.id, body, request) };
});
