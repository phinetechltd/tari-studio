import { NextResponse } from "next/server";

import { handler } from "@/lib/api";
import { verifyProviderLink } from "@/server/provider-links";
import { serveFile } from "@/server/storage";

export const dynamic = "force-dynamic";

/**
 * A reference clip, audio file or picture, fetched by the generation service (BytePlus) while it
 * renders. No sign-in: the signed, expiring link is the permission (src/server/provider-links.ts).
 */
export const GET = handler<{ name: string }>({ public: true }, async ({ request, params, searchParams }) => {
  const key = verifyProviderLink(params.name, searchParams.get("e"), searchParams.get("s"));
  if (!key) return new NextResponse("Not found", { status: 404 });
  return serveFile(key, request);
});
