import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { z } from "zod";

import { GET as adminShot } from "@/app/api/docs/shots/[name]/route";
import { handler } from "@/lib/api";
import { db } from "@/lib/db";
import { DOC_GUIDES } from "@/lib/docs";
import { guideFor, visibleGuides } from "@/server/docs-access";

/**
 * Guests never see the admin guide or its screenshots, and every API failure
 * answers in plain words: validation in the person's terms, no setting names
 * from a missing provider key, and a support reference for the unexpected.
 */

async function answer(fn: () => Promise<unknown>) {
  const route = handler({ public: true }, fn);
  const res = await route(new Request("http://localhost/api/test", { method: "GET" }), { params: Promise.resolve({}) });
  return { status: res.status, body: (await res.json()) as { ok: boolean; error?: { code: string; message: string; details?: unknown } } };
}

describe("access to the admin guide, and friendly errors", () => {
  after(async () => {
    await db.$disconnect();
  });

  it("hides the admin guide and its screenshots from anyone who is not a signed-in platform admin", async () => {
    assert.ok(DOC_GUIDES.some((g) => g.audience === "admin"), "there is an admin guide to hide");
    assert.equal(await guideFor("admin-guide"), null, "a guest gets nothing, as if it did not exist");
    assert.ok(await guideFor("studio"), "public guides stay public");
    const guides = await visibleGuides();
    assert.equal(guides.some((g) => g.audience === "admin"), false);
    for (const g of DOC_GUIDES.filter((x) => x.audience !== "admin")) {
      for (const s of g.sections) assert.doesNotMatch(s.shot?.src ?? "", /platform-/, `${g.slug}: no admin screen in a public guide`);
    }
    const res = await adminShot(new Request("http://localhost/api/docs/shots/platform-ai.png"), { params: Promise.resolve({ name: "platform-ai.png" }) });
    assert.notEqual(res.status, 200, "the screenshot is not served to a guest");
    assert.match(res.headers.get("content-type") ?? "", /json/);
  });

  it("explains validation problems in plain words, per field", async () => {
    const schema = z.object({ title: z.string().min(3), email: z.string().email(), count: z.number().max(4) });
    const { status, body } = await answer(async () => schema.parse({ title: "", email: "nope", count: 9 }));
    assert.equal(status, 422);
    assert.equal(body.error?.message, "Title: Use at least 3 characters.");
    const issues = (body.error?.details as { issues: Array<{ path: string; message: string }> }).issues;
    assert.deepEqual(issues.map((i) => i.message), ["Use at least 3 characters.", "Enter a valid email address.", "Use a number of at most 4."]);
    const custom = await answer(async () => z.object({ name: z.string().min(2, "Name the character") }).parse({ name: "" }));
    assert.equal(custom.body.error?.message, "Name: Name the character", "a schema's own message is kept");
  });

  it("never shows setting names or stack details, and gives a reference for the unexpected", async () => {
    const missing = await answer(async () => {
      const e = new Error("NVIDIA_API_KEY is not set.");
      e.name = "AiNotConfiguredError";
      throw e;
    });
    assert.equal(missing.status, 503);
    assert.doesNotMatch(missing.body.error?.message ?? "", /NVIDIA|API_KEY|not set/);
    assert.match(missing.body.error?.message ?? "", /not switched on yet/);

    const boom = await answer(async () => {
      throw new TypeError("Cannot read properties of undefined (reading 'id')");
    });
    assert.equal(boom.status, 500);
    assert.doesNotMatch(boom.body.error?.message ?? "", /Cannot read|undefined/);
    assert.match(boom.body.error?.message ?? "", /quote [A-Z0-9]{6}\./);

    const dup = await answer(async () => {
      throw new Error("Unique constraint failed on the fields: (`slug`)");
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error?.message, "That already exists. Use a different name or value.");
  });
});
