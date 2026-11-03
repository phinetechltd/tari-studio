import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ZodError } from "zod";

import { ApiError } from "@/lib/api";
import { apiBaseUrl, type ResolvedApiKey } from "@/lib/api-keys";
import { PRODUCT_NAME } from "@/lib/brand";
import { DOC_GUIDES } from "@/lib/docs";
import { LimitReachedError } from "@/lib/limits";
import { can, denialReason } from "@/lib/rbac";
import { orgIdOf } from "@/lib/tenant";

import { OPERATIONS, type Operation } from "./public-api";

/**
 * The MCP server: the public API offered to AI assistants (Claude, Cursor,
 * ChatGPT and any other MCP client) as tools, over Streamable HTTP at /api/mcp.
 *
 * It is stateless: each request builds a server for the key that signed it,
 * registers only the tools that key's owner may use, answers, and is gone.
 * A tool call runs the same operation as the REST route and is held to the
 * same permission; the organisation always comes from the key.
 */

export const MCP_PATH = "/api/mcp";
export const CONNECT_GUIDE_SLUG = "connect-ai-tools";

function instructions(): string {
  return [
    `You are connected to ${PRODUCT_NAME}, an AI marketing studio for African businesses: it makes image and video ads from a description, publishes them to Facebook, Instagram, TikTok and WhatsApp, and follows up leads.`,
    "Start with who_am_i to learn whose team you are working in and the credit balance.",
    "To make an ad: list_brands (so the brand's guidelines shape the prompt), create_studio_project, then describe_ad with the project id and the brand id. The reply is a quote with its credits. Nothing is charged until generate_from_quote. Change length, shape, image/video or model first with update_quote if needed.",
    "Confirm the credits with the person before generate_from_quote; it spends their credits. Afterwards poll get_studio_message (or get_asset) every 10 to 20 seconds until status is READY or FAILED. Images take under a minute, videos a few minutes.",
    "A READY asset's downloadPath is relative to the site and needs the same Authorization header.",
    "Posting to social accounts (schedule_post) publishes publicly: confirm the text, channels and time with the person first.",
    "Call how_to_use for the full guide.",
  ].join("\n");
}

/** The user guide's "Connect AI tools" page as plain text, for the how_to_use tool. */
export function connectGuideText(): string {
  const g = DOC_GUIDES.find((x) => x.slug === CONNECT_GUIDE_SLUG);
  if (!g) return `See ${apiBaseUrl()}/docs.`;
  return [`# ${g.title}`, g.summary, ...g.sections.map((s) => `## ${s.heading}\n\n${s.body}`)].join("\n\n");
}

function toolError(e: unknown): { isError: true; content: Array<{ type: "text"; text: string }> } {
  let text: string;
  if (e instanceof ZodError) text = `The arguments were not valid: ${e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")}`;
  else if (e instanceof ApiError) text = `${e.code}: ${e.message}`;
  else if (e instanceof LimitReachedError) text = `LIMIT_REACHED: ${e.message}`;
  else if (e instanceof Error && (e.name === "AiNotConfiguredError" || e.name === "StandInProviderError")) text = "PROVIDER_NOT_CONFIGURED: this feature is not switched on for this deployment yet.";
  else if (e instanceof Error && e.name === "AiUnavailableError") text = `AI_UNAVAILABLE: ${e.message}`;
  else {
    console.error("[mcp] tool failed", e);
    text = "INTERNAL_ERROR: that did not work. Try again in a moment.";
  }
  return { isError: true, content: [{ type: "text", text }] };
}

function registerOperation(server: McpServer, o: Operation, resolved: ResolvedApiKey) {
  const { principal } = resolved;
  server.registerTool(
    o.name,
    {
      title: o.summary,
      description: o.description,
      inputSchema: o.input,
      annotations: { readOnlyHint: o.readOnly, destructiveHint: false, idempotentHint: o.readOnly, openWorldHint: false },
    },
    async (args) => {
      // Checked again at call time: the role, the key's scope and the two-factor rule, live.
      const reason = denialReason(principal, o.permission);
      if (reason || !can(principal, o.permission)) {
        const why =
          reason === "mfa"
            ? "This action needs a signed-in person with two-factor sign-in; API keys and AI tools cannot do it."
            : reason === "scope"
              ? "This API key is read-only. The person can make a key with read and write access under Settings, API & AI access."
              : reason === "module"
                ? "This part of the product is not in the team's subscription."
                : "The key owner's role does not allow this.";
        return { isError: true, content: [{ type: "text", text: `FORBIDDEN: ${why}` }] };
      }
      try {
        const input = o.input.parse(args ?? {});
        const result = await o.run({ principal, organizationId: orgIdOf(principal) }, input);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return toolError(e);
      }
    },
  );
}

export function buildMcpServer(resolved: ResolvedApiKey): McpServer {
  const server = new McpServer({ name: PRODUCT_NAME, version: "1.0.0" }, { instructions: instructions() });

  // Only tools the key owner may use are offered, so an assistant never sees a
  // tool it would be refused. Permissions are checked again on every call.
  for (const o of OPERATIONS) if (can(resolved.principal, o.permission)) registerOperation(server, o, resolved);

  server.registerTool(
    "how_to_use",
    {
      title: `How to use ${PRODUCT_NAME}`,
      description: `The guide to using ${PRODUCT_NAME} through these tools: the workflow from brand to finished ad, what costs credits, and what the tools cannot do.`,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => ({ content: [{ type: "text", text: connectGuideText() }] }),
  );

  server.registerResource("guide", `${apiBaseUrl()}/docs/${CONNECT_GUIDE_SLUG}`, { title: "Connect AI tools", description: "The user guide page for the API and MCP server", mimeType: "text/markdown" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text: connectGuideText() }],
  }));

  return server;
}

/** Answers one MCP request (initialize, tools/list, tools/call...) for the key that signed it. */
export async function handleMcpRequest(request: Request, resolved: ResolvedApiKey): Promise<Response> {
  const server = buildMcpServer(resolved);
  const transport = new WebStandardStreamableHTTPServerTransport({
    // Stateless: no session ids, and plain JSON answers so any HTTP client works.
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    // The answer is complete once handleRequest resolves in JSON mode.
    void transport.close().catch(() => {});
  }
}

/** What a browser or a curious client sees on GET: how to connect, nothing private. */
export function mcpInfo(): Record<string, unknown> {
  const base = apiBaseUrl();
  return {
    name: `${PRODUCT_NAME} MCP server`,
    transport: "streamable-http",
    url: `${base}${MCP_PATH}`,
    auth: "Send your API key as the header: Authorization: Bearer tsk_...",
    makeAKey: `${base}/settings/api-keys`,
    guide: `${base}/docs/${CONNECT_GUIDE_SLUG}`,
    openapi: `${base}/api/v1/openapi.json`,
    tools: OPERATIONS.map((o) => o.name).concat("how_to_use"),
  };
}
