import { handler } from "@/lib/api";

import { startScreenplay } from "@/server/stories";

export const dynamic = "force-dynamic";

/** Writes every scene's conversation, voice-over, length, transition and wardrobe (no credits). */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, request }) => ({ story: await startScreenplay(principal, params.id, request) }));
