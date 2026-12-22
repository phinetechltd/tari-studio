import { NextResponse } from "next/server";

import { handler } from "@/lib/api";
import { importTemplateWorkbook } from "@/server/marketing-excel";

export const dynamic = "force-dynamic";

/** The blank import template, with an example row and a sheet explaining each column. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => {
  const buffer = await importTemplateWorkbook();
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="marketing-contacts-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
});
