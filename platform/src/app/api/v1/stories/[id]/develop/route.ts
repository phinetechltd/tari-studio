import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /stories/{id}/develop. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("choose_story_direction"), { principal, request, params, searchParams }),
);
