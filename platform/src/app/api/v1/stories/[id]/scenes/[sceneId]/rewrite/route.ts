import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /stories/{id}/scenes/{sceneId}/rewrite. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const POST = handler<{ id: string; sceneId: string }>({ permission: "ai:generate" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("rewrite_story_scene"), { principal, request, params, searchParams }),
);
