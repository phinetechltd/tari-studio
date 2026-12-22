import { ApiError, handler } from "@/lib/api";
import { saveTextPrices, textPricesRaw } from "@/server/ai-prices";

export const dynamic = "force-dynamic";

/** Prices for text models with no list price (US$ per million tokens). New calls are metered with them. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => textPricesRaw());

export const PUT = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "We could not read that request. Refresh the page and try again.");
  }
  return saveTextPrices(principal, body, request);
});
