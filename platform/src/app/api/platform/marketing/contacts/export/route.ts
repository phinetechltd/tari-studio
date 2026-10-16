import { NextResponse } from "next/server";

import { ApiError, handler } from "@/lib/api";
import { contactFilterSchema, exportContacts } from "@/server/marketing-contacts";

export const dynamic = "force-dynamic";

function needMfa(principal: { mfa?: boolean }, what: string) {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", `Turn on two-factor sign-in (Security) before you ${what}.`);
}

/** The contact list (with the current filter) as an Excel workbook. Audited. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, searchParams }) => {
  needMfa(principal, "export contacts");
  const filter = contactFilterSchema.parse({
    q: searchParams.get("q") || undefined,
    category: searchParams.get("category") || undefined,
    tag: searchParams.get("tag") || undefined,
    status: searchParams.get("status") || undefined,
  });
  const { buffer } = await exportContacts(principal, filter, request);
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="marketing-contacts-${day}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
});
