import { z } from "zod";

import { ApiError, handler, parseBody } from "@/lib/api";
import { sendMessage, type PageContext } from "@/server/assistant";
import { readUploads, UploadError } from "@/server/storage";

export const dynamic = "force-dynamic";

const pageSchema = z
  .object({
    path: z.string().max(200),
    name: z.string().max(80).optional(),
    detail: z.string().max(300).optional(),
  })
  .optional();

const jsonBody = z.object({ text: z.string().max(10_000).default(""), page: pageSchema });

/**
 * Post a message to a chat. JSON { text, page? } for plain messages; multipart
 * with a `text` field (and an optional `page` JSON field) plus up to 3 `file`
 * parts when pictures are attached. `page` tells the assistant where in the
 * app the person is, so it reads the question with that context without being
 * told again. The answer and any proposals come back in the same response.
 */
export const POST = handler<{ id: string }>({ permission: "assistant:use" }, async ({ principal, request, params }) => {
  let text = "";
  let files: File[] = [];
  let page: PageContext | undefined;
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    let upload;
    try {
      upload = await readUploads(request, 3);
    } catch (e) {
      if (e instanceof UploadError) throw new ApiError(422, "VALIDATION_FAILED", e.message);
      throw e;
    }
    text = upload.fields.text ?? "";
    files = upload.files;
    if (upload.fields.page) page = parsePage(upload.fields.page);
  } else {
    ({ text, page } = await parseBody(request, jsonBody));
  }
  try {
    return await sendMessage(principal, params.id, text, files, request, page);
  } catch (e) {
    if (e instanceof UploadError) throw new ApiError(422, "VALIDATION_FAILED", e.message);
    throw e;
  }
});

function parsePage(raw: string): PageContext | undefined {
  try {
    const parsed = pageSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
