import { NextResponse } from "next/server";

import { fail, handler } from "@/lib/api";
import { principalFromApiKey } from "@/lib/api-keys";
import { bearerApiKey } from "@/lib/api-key-format";
import { handleMcpRequest, mcpInfo } from "@/server/mcp";

export const dynamic = "force-dynamic";

/**
 * The MCP server for AI assistants (src/server/mcp.ts). Public at the route
 * level so handler() does not demand a console session; the API key in the
 * Authorization header is what admits a request, and each tool call is then
 * held to that key owner's own permissions.
 */

const unauthenticated = () =>
  fail(401, "INVALID_API_KEY", "Send your API key as the header Authorization: Bearer tsk_... Make one under Settings, API & AI access.", undefined, {
    headers: { "WWW-Authenticate": 'Bearer realm="mcp"' },
  });

/** How to connect, for anyone who opens the address in a browser. */
export const GET = handler({ public: true }, async () => mcpInfo());

export const POST = handler({ public: true }, async ({ request, apiKey }) => {
  // handler() has already checked and rate-limited a key it found; a request without one is refused here.
  const token = apiKey ? bearerApiKey(request.headers) : null;
  const resolved = token ? await principalFromApiKey(token) : null;
  if (!resolved) return unauthenticated();
  const res = await handleMcpRequest(request, resolved);
  return new NextResponse(res.body, { status: res.status, headers: res.headers });
});

/** Stateless server: there is no session to end. */
export const DELETE = handler({ public: true }, async () => fail(405, "METHOD_NOT_ALLOWED", "This MCP server keeps no sessions.", undefined, { headers: { Allow: "GET, POST" } }));
