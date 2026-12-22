import "server-only";

import { zodToJsonSchema } from "zod-to-json-schema";

import { apiBaseUrl } from "@/lib/api-keys";
import { PRODUCT_NAME } from "@/lib/brand";

import { OPERATIONS, type Operation } from "./public-api";

/**
 * The OpenAPI 3.1 document for /api/v1, built from the operation table so it
 * can never drift from what the routes accept. Served at /api/v1/openapi.json;
 * paste it into any API client or an AI tool that reads OpenAPI.
 */

type Json = Record<string, unknown>;

function schemaOf(o: Operation): Json {
  const s = zodToJsonSchema(o.input, { target: "openApi3", $refStrategy: "none" }) as Json;
  return s;
}

function pathParams(path: string): string[] {
  return [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
}

function tagOf(path: string): string {
  const first = path.split("/")[1] ?? "";
  return { me: "Me", brands: "Brands", products: "Products", characters: "Characters", templates: "Templates", campaigns: "Campaigns", leads: "Leads", channels: "Social", posts: "Social", tasks: "Content tasks", assets: "Library", credits: "Credits", models: "Studio", studio: "Studio" }[first] ?? "Other";
}

const ENVELOPE_OK = { type: "object", required: ["ok", "data"], properties: { ok: { const: true }, data: { type: "object" } } };
const ENVELOPE_FAIL = {
  type: "object",
  required: ["ok", "error"],
  properties: {
    ok: { const: false },
    error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, details: {} } },
  },
};

export function openApiDocument(): Json {
  const base = apiBaseUrl();
  const paths: Json = {};

  for (const o of OPERATIONS) {
    const params = pathParams(o.path);
    const schema = schemaOf(o);
    const props = ((schema.properties as Json | undefined) ?? {}) as Record<string, Json>;
    const required = new Set(((schema.required as string[] | undefined) ?? []).filter((r) => !params.includes(r)));

    const parameters: Json[] = params.map((name) => ({
      name,
      in: "path",
      required: true,
      schema: props[name] ?? { type: "string" },
      description: (props[name]?.description as string | undefined) ?? undefined,
    }));

    const entry: Json = {
      operationId: o.name,
      summary: o.summary,
      description: o.description,
      tags: [tagOf(o.path)],
      security: [{ apiKey: [] }],
      "x-permission": o.permission,
      "x-mcp-tool": o.name,
      responses: {
        "200": { description: "OK", content: { "application/json": { schema: ENVELOPE_OK } } },
        "401": { description: "The API key is missing, invalid, revoked or expired", content: { "application/json": { schema: ENVELOPE_FAIL } } },
        "403": { description: "The key owner's role, the key's scope, or two-factor rules do not allow this", content: { "application/json": { schema: ENVELOPE_FAIL } } },
        "422": { description: "The input was not valid", content: { "application/json": { schema: ENVELOPE_FAIL } } },
        "429": { description: "Too many requests with this key; see Retry-After", content: { "application/json": { schema: ENVELOPE_FAIL } } },
      },
    };

    if (o.method === "GET") {
      for (const [name, prop] of Object.entries(props)) {
        if (params.includes(name)) continue;
        parameters.push({ name, in: "query", required: required.has(name), schema: prop, description: prop.description });
      }
    } else {
      const bodyProps = Object.fromEntries(Object.entries(props).filter(([k]) => !params.includes(k)));
      entry.requestBody = {
        required: required.size > 0,
        content: { "application/json": { schema: { type: "object", properties: bodyProps, required: [...required], additionalProperties: false } } },
      };
    }
    if (parameters.length) entry.parameters = parameters;

    const pathItem = ((paths[o.path] as Json | undefined) ?? {}) as Json;
    pathItem[o.method.toLowerCase()] = entry;
    paths[o.path] = pathItem;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: `${PRODUCT_NAME} API`,
      version: "1.0.0",
      description:
        `The public API of ${PRODUCT_NAME}: brands, products, campaigns, leads, social posts, content tasks, the media library and the Studio (describe an ad, read the quote, generate, download). ` +
        `Authenticate with an API key from Settings, API & AI access, sent as \`Authorization: Bearer tsk_...\`. ` +
        `Every answer is an envelope: \`{"ok": true, "data": ...}\` or \`{"ok": false, "error": {"code", "message"}}\`. ` +
        `The same operations are offered to AI assistants as MCP tools at ${base}/api/mcp.`,
    },
    servers: [{ url: `${base}/api/v1` }],
    tags: ["Me", "Brands", "Products", "Characters", "Templates", "Campaigns", "Leads", "Social", "Content tasks", "Library", "Credits", "Studio"].map((name) => ({ name })),
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", bearerFormat: "tsk_ API key", description: "An API key made under Settings, API & AI access." } },
    },
    security: [{ apiKey: [] }],
    paths,
  };
}
