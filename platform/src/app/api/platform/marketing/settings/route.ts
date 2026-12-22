import { handler, parseBody } from "@/lib/api";
import { marketingSettings, marketingSettingsSchema, saveMarketingSettings } from "@/server/marketing-contacts";

export const dynamic = "force-dynamic";

export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => ({ settings: await marketingSettings() }));

/** Sending speed and the footer every marketing email carries. */
export const PUT = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, marketingSettingsSchema);
  return { settings: await saveMarketingSettings(principal, input, request) };
});
