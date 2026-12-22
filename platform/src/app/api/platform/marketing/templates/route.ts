import { handler, parseBody } from "@/lib/api";
import { createTemplate, listTemplates, templateInputSchema } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => ({ templates: await listTemplates() }));

export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, templateInputSchema);
  return { template: await createTemplate(principal, input, request) };
});
