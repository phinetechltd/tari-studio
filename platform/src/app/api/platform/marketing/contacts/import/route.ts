import { ApiError, handler } from "@/lib/api";
import { importContacts } from "@/server/marketing-contacts";
import { MAX_SHEET_BYTES, SheetError } from "@/server/marketing-excel";

export const dynamic = "force-dynamic";

function needMfa(principal: { mfa?: boolean }, what: string) {
  if (!principal.mfa) throw new ApiError(403, "MFA_REQUIRED", `Turn on two-factor sign-in (Security) before you ${what}.`);
}

/**
 * Imports contacts from an Excel workbook or CSV. `dryRun=1` only reports what would
 * happen; the console shows that summary before the person confirms.
 */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  needMfa(principal, "import contacts");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_SHEET_BYTES + 256 * 1024) throw new ApiError(413, "TOO_LARGE", "Spreadsheets can be at most 8 MB.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Send the spreadsheet as a file upload.");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw new ApiError(400, "BAD_REQUEST", "Choose a spreadsheet to import.");
  try {
    return await importContacts(principal, file, { dryRun: form.get("dryRun") === "1", request });
  } catch (error) {
    if (error instanceof SheetError) throw new ApiError(400, "BAD_SHEET", error.message);
    throw error;
  }
});
