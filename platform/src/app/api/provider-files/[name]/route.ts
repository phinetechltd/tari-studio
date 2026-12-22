import { NextResponse } from "next/server";

import { verifyProviderLink } from "@/server/provider-links";
import { serveFile } from "@/server/storage";

export const dynamic = "force-dynamic";

/**
 * A reference clip, audio file or picture, fetched by the generation service (BytePlus) while it
 * renders. No sign-in: the signed, expiring link is the permission (src/server/provider-links.ts).
 */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const url = new URL(request.url);
  const key = verifyProviderLink(name, url.searchParams.get("e"), url.searchParams.get("s"));
  if (!key) return new NextResponse("Not found", { status: 404 });
  return serveFile(key, request);
}
