import { NextResponse } from "next/server";

import { handler } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Where the phone posts files shared to the installed app (manifest share_target).
 * The service worker normally answers this itself and hands the files to the
 * Studio; this route is reached only before it is running (the first share right
 * after installing). Nothing is read or kept: the Studio explains to share again.
 * The Location is relative, so the redirect stays on the public origin behind the proxy.
 */
const toStudio = (state: string) => new NextResponse(null, { status: 303, headers: { Location: `/content?shared=${state}`, "Cache-Control": "no-store" } });

export const POST = handler({ public: true }, async () => toStudio("unavailable"));
export const GET = handler({ public: true }, async () => toStudio("unavailable"));
