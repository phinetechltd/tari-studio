import { handler } from "@/lib/api";
import { operation, runOperation } from "@/server/public-api";

export const dynamic = "force-dynamic";

// Public API v1: /brands/{id}. The operation itself is declared in src/server/public-api.ts;
// this file only names the permission (checked by handler) and hands over the request.
export const GET = handler<{ id: string }>({ permission: "brand:read" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("get_brand"), { principal, request, params, searchParams }),
);

export const PATCH = handler<{ id: string }>({ permission: "brand:write" }, async ({ principal, request, params, searchParams }) =>
  runOperation(operation("update_brand"), { principal, request, params, searchParams }),
);
