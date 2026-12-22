import { NextResponse } from "next/server";

import { handler } from "@/lib/api";
import { readImage } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

/**
 * Pictures in marketing emails. Public, because inboxes fetch them without signing in;
 * only uploaded email pictures are served, by an unguessable id, and cached for a year.
 */
export const GET = handler<{ id: string }>({ public: true }, async ({ params }) => {
  const image = await readImage(params.id);
  if (!image) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.mimeType, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
});
