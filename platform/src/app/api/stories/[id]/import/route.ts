import { handler } from "@/lib/api";
import { retryStorybookImport } from "@/server/storybook-import";

export const dynamic = "force-dynamic";

/** Reads a storybook PDF that could not be read once more. */
export const POST = handler<{ id: string }>({ permission: "ai:generate" }, async ({ principal, params }) => ({
  story: await retryStorybookImport(principal, params.id),
}));
