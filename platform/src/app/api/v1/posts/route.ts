import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /posts. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const GET = handler({ permission: "post:read" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("list_posts"), { principal, request, params, searchParams }),
);

export const POST = handler({ permission: "post:schedule" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("schedule_post"), { principal, request, params, searchParams }),
);
