import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /characters. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const GET = handler({ permission: "character:read" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("list_characters"), { principal, request, params, searchParams }),
);
