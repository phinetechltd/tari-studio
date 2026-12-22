import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { archiveTemplate, duplicateTemplate, getTemplate, templateInputSchema, updateTemplate } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

export const GET = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ params }) => ({ template: await getTemplate(params.id) }));

export const PUT = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => {
  const input = await parseBody(request, templateInputSchema);
  return { template: await updateTemplate(principal, params.id, input, request) };
});

/** Archives the template; campaigns already sent keep their copy. */
export const DELETE = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => archiveTemplate(principal, params.id, request));

const actionBody = z.object({ action: z.literal("duplicate") });

export const POST = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => {
  await parseBody(request, actionBody);
  return { template: await duplicateTemplate(principal, params.id, request) };
});
