import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { ApiError, handler } from "@/lib/api";
import { viewerIsPlatformAdmin } from "@/server/docs-access";

export const dynamic = "force-dynamic";

/**
 * Screenshots of admin screens for the admin guide, kept in private-docs/ (not
 * public/) and served only to a signed-in platform admin. Anyone else gets a 404.
 */
export const GET = handler<{ name: string }>({ account: true }, async ({ params }) => {
  if (!/^[a-z0-9-]+\.png$/.test(params.name) || !(await viewerIsPlatformAdmin())) {
    throw new ApiError(404, "NOT_FOUND", "Page not found.");
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(path.join(process.cwd(), "private-docs", params.name));
  } catch {
    throw new ApiError(404, "NOT_FOUND", "Page not found.");
  }
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
});
