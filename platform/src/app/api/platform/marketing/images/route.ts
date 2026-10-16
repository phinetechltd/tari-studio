import { ApiError, handler } from "@/lib/api";
import { listImages, MAX_EMAIL_IMAGE_BYTES, uploadImage } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

/** Pictures uploaded for emails. */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async () => ({ images: await listImages() }));

/** Uploads a picture (resized for email and served publicly so inboxes can show it). */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EMAIL_IMAGE_BYTES + 256 * 1024) throw new ApiError(413, "TOO_LARGE", "Pictures can be at most 10 MB.");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "BAD_REQUEST", "Send the picture as a file upload.");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw new ApiError(400, "BAD_REQUEST", "Choose a picture to upload.");
  return { image: await uploadImage(principal, file) };
});
