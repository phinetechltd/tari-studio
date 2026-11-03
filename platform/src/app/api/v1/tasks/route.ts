import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /tasks. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const GET = handler({ permission: "content:read" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("list_tasks"), { principal, request, params, searchParams }),
);

export const POST = handler({ permission: "task:write" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("create_task"), { principal, request, params, searchParams }),
);
