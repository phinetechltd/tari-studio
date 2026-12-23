import { NextResponse } from "next/server";

import { handler } from "@/lib/api";
import { EDITIONS, type Edition } from "@/lib/storybook-editions";
import { storybookFile } from "@/server/storybook-export";

export const dynamic = "force-dynamic";

/**
 * The storybook to read before any video is made: ?format=pdf (default) or docx (Word); a PDF in
 * ?edition=storyboard (default, the realistic visual edition), comic or script.
 */
export const GET = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params, searchParams }) => {
  const format = searchParams.get("format") === "docx" ? "docx" : "pdf";
  const asked = searchParams.get("edition");
  const edition: Edition = (EDITIONS as readonly string[]).includes(asked ?? "") ? (asked as Edition) : "storyboard";
  const file = await storybookFile(principal, params.id, format, edition);
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
