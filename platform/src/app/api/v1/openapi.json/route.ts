import { NextResponse } from "next/server";

import { handler } from "@/lib/api";
import { openApiDocument } from "@/server/openapi";

export const dynamic = "force-dynamic";

/** The OpenAPI document for /api/v1 (src/server/openapi.ts). Names routes and fields; holds nothing private. */
export const GET = handler({ public: true }, async () =>
  NextResponse.json(openApiDocument(), { headers: { "Cache-Control": "public, max-age=300" } }),
);
