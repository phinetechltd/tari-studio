import { ApiError, handler } from "@/lib/api";
import { IMPORT_MAX_BYTES } from "@/lib/storybook-import";
import { startStorybookImport } from "@/server/storybook-import";

export const dynamic = "force-dynamic";

/** A storybook PDF to read into a new story: the worker reads it; the story page shows it reading. */
export const POST = handler({ permission: "ai:generate" }, async ({ principal, request }) => {
  if (Number(request.headers.get("content-length") ?? 0) > IMPORT_MAX_BYTES + 512 * 1024) {
    throw new ApiError(413, "VALIDATION_FAILED", `A storybook PDF can be at most ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "VALIDATION_FAILED", "Choose the storybook PDF to bring in.");
  return { story: await startStorybookImport(principal, file, request) };
});
