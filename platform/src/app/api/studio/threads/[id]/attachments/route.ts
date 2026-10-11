import { ApiError, handler } from "@/lib/api";
import { MAX_ATTACHMENTS } from "@/lib/studio-routing";
import { orgIdOf } from "@/lib/tenant";
import { saveAttachment } from "@/server/studio-attachments";

export const dynamic = "force-dynamic";

/** Attach pictures, MP4 clips or WAV audio to a project; the next message sends them to the model as references. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, request, params }) => {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > 110 * 1024 * 1024) throw new ApiError(413, "TOO_LARGE", "That upload is too large. Clips can be at most 100 MB.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Send the files as a form upload.");
  }
  const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
  if (files.length === 0) throw new ApiError(422, "VALIDATION_FAILED", "Choose a file to attach.");
  if (files.length > MAX_ATTACHMENTS) throw new ApiError(422, "VALIDATION_FAILED", `Attach at most ${MAX_ATTACHMENTS} files at a time.`);
  const saved = [];
  for (const f of files) saved.push(await saveAttachment(orgIdOf(principal), params.id, principal.userId, f));
  return { attachments: saved };
});
