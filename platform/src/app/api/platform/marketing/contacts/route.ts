import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { contactFilterSchema, contactInputSchema, createContact, deleteContacts, listContacts } from "@/server/marketing-contacts";

export const dynamic = "force-dynamic";

/** Marketing contacts, filtered and paged (Platform admin -> Marketing -> Contacts). */
export const GET = handler({ permission: "platform:manage", allowPlatform: true }, async ({ searchParams }) => {
  const filter = contactFilterSchema.parse({
    q: searchParams.get("q") || undefined,
    category: searchParams.get("category") || undefined,
    tag: searchParams.get("tag") || undefined,
    status: searchParams.get("status") || undefined,
  });
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
  return listContacts(filter, page, 50);
});

/** Adds one business by hand. */
export const POST = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, contactInputSchema);
  return { contact: await createContact(principal, input, request) };
});

const deleteBody = z.object({ ids: z.array(z.string().max(40)).min(1).max(1000) });

/** Deletes contacts for good (with their send history). */
export const DELETE = handler({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request }) => {
  const { ids } = await parseBody(request, deleteBody);
  return deleteContacts(principal, ids, request);
});
