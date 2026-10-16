import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { CONTACT_STATUSES, contactInputSchema, deleteContacts, updateContact } from "@/server/marketing-contacts";

export const dynamic = "force-dynamic";

const patchBody = contactInputSchema.partial().extend({ status: z.enum(CONTACT_STATUSES).optional() });

/** Edits a contact; status changes (e.g. marking someone unsubscribed) are audited. */
export const PATCH = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => {
  const input = await parseBody(request, patchBody);
  return { contact: await updateContact(principal, params.id, input, request) };
});

export const DELETE = handler<{ id: string }>({ permission: "platform:manage", allowPlatform: true }, async ({ principal, request, params }) => deleteContacts(principal, [params.id], request));
