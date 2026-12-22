import { handler } from "@/lib/api";
import { queueOverview } from "@/server/queue-admin";

export const dynamic = "force-dynamic";

/** What the worker is doing and what waits, for Platform admin -> Tasks & schedules (refreshed every few seconds). */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => queueOverview());
