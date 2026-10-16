import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { audienceCount, audienceSchema } from "@/server/marketing-campaigns";

export const dynamic = "force-dynamic";

/** How many contacts a group reaches (only those who can be emailed), and a few of them. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ request }) => {
  const { audience } = await parseBody(request, z.object({ audience: audienceSchema }));
  return audienceCount(audience);
});
