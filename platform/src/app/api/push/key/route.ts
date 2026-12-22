import { handler } from "@/lib/api";
import { pushPublicKey } from "@/server/web-push";

export const dynamic = "force-dynamic";

/** The public key a phone subscribes to push with; null when push is not available on this server. */
export const GET = handler({ account: true }, async () => ({ publicKey: await pushPublicKey() }));
