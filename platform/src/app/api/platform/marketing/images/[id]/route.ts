import { handler } from "@/lib/api";
import { deleteImage } from "@/server/marketing-templates";

export const dynamic = "force-dynamic";

/** Removes a picture. Emails already sent that show it will show a broken picture, so the console asks first. */
export const DELETE = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ params }) => deleteImage(params.id));
