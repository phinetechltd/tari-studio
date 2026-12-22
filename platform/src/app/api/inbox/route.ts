import { handler } from "@/lib/api";
import { countConversations, listConversations } from "@/server/whatsapp";

/** Conversations for the inbox list; `limit` grows as people press "Show more" (up to 500). */
export const GET = handler({ permission: "inbox:read" }, async ({ principal, searchParams }) => {
  const filter = { status: searchParams.get("status") ?? undefined, q: searchParams.get("q") ?? undefined };
  const limit = Math.min(500, Math.max(1, Number(searchParams.get("limit")) || 50));
  const [conversations, total] = await Promise.all([listConversations(principal, filter, limit), countConversations(principal, filter)]);
  return { conversations, total };
});
