import { z } from "zod";

import { handler, parseBody } from "@/lib/api";
import { deleteMessage, editMessage } from "@/server/assistant";

/**
 * Edit or remove one message in the person's own chat. Edits re-screen the
 * text; removal takes the message's proposals with it. Both work on the
 * person's and the assistant's messages — it is their console data.
 */

const Body = z.object({ text: z.string().min(1).max(8000) });

export const PATCH = handler({ permission: "assistant:use" }, async ({ principal, request, params }) => {
  const { text } = await parseBody(request, Body);
  return editMessage(principal, params.id, text, request);
});

export const DELETE = handler({ permission: "assistant:use" }, async ({ principal, params, request }) => {
  return deleteMessage(principal, params.id, request);
});
