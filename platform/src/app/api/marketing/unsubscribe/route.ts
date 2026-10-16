import { ApiError, handler } from "@/lib/api";
import { unsubscribe } from "@/server/marketing-campaigns";

export const dynamic = "force-dynamic";

/**
 * Unsubscribes from marketing email. Public: the token in the link is the proof.
 * Two callers: the unsubscribe page (JSON body), and mail apps' one-click button
 * (RFC 8058: a POST with "List-Unsubscribe=One-Click" and the token in the address).
 * A GET never unsubscribes, so link scanners cannot do it by accident.
 */
export const POST = handler({ public: true }, async ({ request, searchParams }) => {
  let token = searchParams.get("token") ?? "";
  let how: "page" | "one-click" = "one-click";
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token === "string") {
      token = body.token;
      how = "page";
    }
  }
  const done = await unsubscribe(token, how, request);
  if (!done) throw new ApiError(404, "NOT_FOUND", "That unsubscribe link is not valid. Reply to the email and we will remove you.");
  return done;
});
