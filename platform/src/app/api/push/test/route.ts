import { ApiError, handler } from "@/lib/api";
import { PRODUCT_NAME } from "@/lib/brand";
import { hit } from "@/lib/ratelimit";
import { sendPush } from "@/server/web-push";

export const dynamic = "force-dynamic";

/** Sends a test notification to the person's own phones, so they can see it works. */
export const POST = handler({ account: true }, async ({ account }) => {
  const limit = await hit(`push-test:${account!.userId}`, { limit: 10, windowSec: 3600 });
  if (!limit.allowed) throw new ApiError(429, "RATE_LIMITED", "Test notifications are limited to ten an hour.");
  const result = await sendPush([account!.userId], { title: `${PRODUCT_NAME} notifications are on`, body: "This is how you will hear when a video is ready.", href: "/app", tag: "test" });
  if (result.sent === 0) throw new ApiError(409, "NO_DEVICE", "No phone received it. Turn notifications on for this phone first, then try again.");
  return result;
});
