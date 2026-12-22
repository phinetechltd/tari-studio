import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /stories. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const GET = handler({ permission: "ai:generate" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("list_stories"), { principal, request, params, searchParams }),
);

export const POST = handler({ permission: "ai:generate" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("create_story"), { principal, request, params, searchParams }),
);
