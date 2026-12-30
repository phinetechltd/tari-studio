import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";

import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import type { Principal } from "@/lib/rbac";
import { setChatTransportForTests, type ChatInput } from "@/server/ai";
import { resolveKey } from "@/server/storage";
import { getStory, runScreenplay } from "@/server/stories";
import { IMPORT_TEXT_MODEL, IMPORT_VISION_MODEL, retryStorybookImport, runCastFaces, runStorybookImport, startStorybookImport } from "@/server/storybook-import";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

async function tenant() {
  const org = await makeOrg({ plan: "STARTER" });
  const { user } = await makeUser();
  await addMember(user.id, org.id, "OWNER");
  const p: Principal = { userId: user.id, organizationId: org.id, role: "OWNER", extraPermissions: [], enabledModules: new Set<string>(MODULE_KEYS), mfa: true };
  // Story writing (the screenplay pass) needs the AI writing module, as on a real team.
  await db.organizationModule.create({ data: { organizationId: org.id, moduleKey: "AI_CONTENT", enabled: true } });
  return { org, user, p };
}

/**
 * A two-page storybook: a scene picture and its heading on each page, a cast portrait on page 2.
 * "story" adds a storyboard's paragraphs (a text layer worth reading alone); "none" leaves no text at all.
 */
async function storybookPdf(text: "short" | "story" | "none" = "short"): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const [i, colour] of ["#c0392b", "#2e86c1"].entries()) {
    const png = await sharp({ create: { width: 800, height: 450, channels: 3, background: colour } }).png().toBuffer();
    const img = await doc.embedPng(png);
    const page = doc.addPage([595, 842]);
    page.drawImage(img, { x: 50, y: 450, width: 495, height: 278 });
    if (text === "none") continue;
    page.drawText(`SCENE ${i + 1} — ${i ? "THE CLIFF" : "THE LAB"}`, { x: 50, y: 780, size: 14, font });
    page.drawText(i ? "Amara climbs the cliff." : "Amara finds the map.", { x: 50, y: 420, size: 10, font });
    if (text === "story") {
      for (const [j, line] of ["Amara, braids tied back, leans over the bench in the Nairobi lab.", "The old map glows gold under the lamp and the others gather close.", "Kivuli the drongo watches from the window as the light grows."].entries()) {
        page.drawText(line, { x: 50, y: 400 - j * 14, size: 10, font });
      }
    }
  }
  const bytes = await doc.save();
  return new File([Buffer.from(bytes)], "The Lab Map.pdf", { type: "application/pdf" });
}

const ANSWER = {
  title: "The Lab Map",
  logline: "A young engineer finds an ancient map in a Nairobi lab and follows it to a cliff.",
  premise: "Amara, a young engineer in Nairobi, finds a glowing map and follows it into the Rift Valley.",
  setting: { place: "Nairobi and the Rift Valley", time: "Present day", world: "" },
  culture: "Contemporary Kenya",
  genres: ["cinematic-drama", "not-a-genre"],
  pictureStyle: "comic",
  look: "Clean graphic-novel ink with warm colour.",
  tagline: "Some maps find you.",
  characters: [
    { name: "Amara", role: "Leader", look: "Braids, denim jacket", voice: "Quick and sure", portrait: { page: 2, box: [100, 200, 300, 400] } },
    { name: "Kivuli", role: "The witness", look: "A black drongo", voice: "", portrait: null },
  ],
  scenes: [
    { title: "The Lab", place: "Nairobi lab", summary: "Amara finds the map.", action: "", narration: "", dialogue: [{ speaker: "Amara", line: "Look at this." }], characters: ["Amara"], visual: "A lab lit by a glowing map", picture: { page: 1, picture: 1 } },
    { title: "The Cliff", place: "Rift Valley", summary: "Amara climbs the cliff.", action: "", narration: "", dialogue: [], characters: ["Amara", "Kivuli"], visual: "A cliff at dawn", picture: { page: 2, box: [60, 100, 660, 450] } },
  ],
};

describe("Storybook PDF import", () => {
  let storage: string;
  let calls: ChatInput[] = [];
  before(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "storybook-import-"));
    process.env.STORAGE_DIR = storage;
    resetEnvCache();
  });
  after(async () => {
    setChatTransportForTests(null);
    await rm(storage, { recursive: true, force: true });
  });

  it("reads a storybook into a story with its scenes, scene pictures and cast portraits", async () => {
    const t = await tenant();
    // A character of the same name already in the library is used, not duplicated.
    const existing = await db.character.create({ data: { organizationId: t.org.id, name: "amara", description: "", createdById: t.user.id } });
    calls = [];
    setChatTransportForTests(async (call) => {
      calls.push(call);
      return { text: `Here it is:\n${JSON.stringify(ANSWER)}` };
    });

    const started = await startStorybookImport(t.p, await storybookPdf());
    assert.equal(started.status, "IMPORTING");
    assert.equal(started.imported, true);
    const job = await db.job.findFirst({ where: { type: "story.import", organizationId: t.org.id } });
    assert.ok(job, "the book is read in the worker");

    await runStorybookImport(started.id, { characters: true, fileName: "The Lab Map.pdf" }, false);
    const story = await getStory(t.p, started.id);
    assert.equal(story.status, "READY", story.error ?? "");
    assert.equal(story.title, "The Lab Map");
    assert.deepEqual(story.genres, ["cinematic-drama"], "unknown genres are dropped");
    assert.equal(story.controls.pictureStyle, "comic");
    assert.equal(story.scenes.length, 2);
    assert.equal(story.scenes[0]!.dialogue[0]!.line, "Look at this.");

    // The model saw both pages, with their pictures listed and the headings as text.
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.messages[0]!.images?.length, 2);
    assert.match(calls[0]!.messages[0]!.content, /SCENE 1 — THE LAB/);
    assert.match(calls[0]!.messages[0]!.content, /Pictures on it: 1: \[/);

    // Every scene has the book's own picture, ready, at no cost.
    for (const sc of story.scenes) {
      assert.equal(sc.picture?.status, "READY");
      assert.ok(sc.picture?.fileUrl);
    }
    const pics = await db.generatedAsset.findMany({ where: { organizationId: t.org.id, model: "storybook-import" } });
    assert.equal(pics.length, 2);
    assert.ok(pics.every((p) => p.tokensCharged === 0 && p.storageKey && existsSync(resolveKey(p.storageKey))));

    // The cast: Amara is the existing character with a portrait added; Kivuli is new, with no portrait.
    assert.equal(story.characterIds.length, 2);
    assert.ok(story.characterIds.includes(existing.id));
    const amaraPics = await db.characterImage.findMany({ where: { characterId: existing.id } });
    assert.equal(amaraPics.length, 1);
    const portrait = await sharp(resolveKey(amaraPics[0]!.storageKey)).metadata();
    assert.ok((portrait.width ?? 0) > 100 && (portrait.height ?? 0) > 100);
    const kivuli = await db.character.findFirstOrThrow({ where: { organizationId: t.org.id, name: "Kivuli" }, include: { images: true } });
    assert.equal(kivuli.images.length, 0);
    assert.equal(await db.character.count({ where: { organizationId: t.org.id } }), 2);
    assert.ok(story.cast.some((c) => c.name === "Amara" && c.characterId === existing.id && c.picture));

    // Read again, the book's scenes are replaced along with their pictures: none are left behind.
    await db.story.update({ where: { id: started.id }, data: { status: "IMPORTING" } });
    await runStorybookImport(started.id, { characters: true, fileName: "The Lab Map.pdf" }, false);
    const reread = await getStory(t.p, started.id);
    assert.equal(reread.status, "READY");
    assert.ok(reread.scenes.every((sc) => sc.picture?.status === "READY"));
    const after = await db.generatedAsset.findMany({ where: { organizationId: t.org.id, model: "storybook-import" } });
    assert.equal(after.length, 2, "only the new read's pictures remain");
    assert.ok(pics.every((p) => !existsSync(resolveKey(p.storageKey!))), "the old pictures' files are removed");
    assert.equal(await db.character.count({ where: { organizationId: t.org.id } }), 2, "the cast is reused, not duplicated");

    // The book has captions, not conversations: the screenplay pass is queued by itself, and writes
    // each scene's lines, wardrobe (carried scene to scene) and transition.
    assert.equal(reread.screenplay.state, "writing");
    assert.ok(await db.job.findFirst({ where: { type: "story.screenplay", organizationId: t.org.id, status: "QUEUED" } }));
    setChatTransportForTests(null);
    await runScreenplay(started.id);
    await db.job.updateMany({ where: { type: "story.screenplay", organizationId: t.org.id }, data: { status: "DONE" } });
    const scripted = await getStory(t.p, started.id);
    assert.equal(scripted.screenplay.needed, false);
    assert.equal(scripted.screenplay.state, null);
    assert.deepEqual(scripted.scenes[0]!.dialogue.map((d) => d.speaker), ["Amara"]);
    assert.deepEqual(scripted.scenes[1]!.dialogue.map((d) => d.speaker), ["Amara", "Kivuli"]);
    assert.equal(scripted.scenes[1]!.transition, "fade to black");
    assert.deepEqual(scripted.scenes[1]!.wardrobe?.find((w) => w.name === "Amara"), { name: "Amara", outfit: "Amara's green field jacket" }, "Amara wears the same in scene 2");
    assert.equal(scripted.book?.characters.find((c) => c.name === "Amara")?.outfit, "Amara's green field jacket");
    assert.ok(scripted.scenes.every((sc) => sc.picture?.status === "READY"), "the pictures stay");
  });

  it("fails clearly on an unreadable answer, and reads again on request", async () => {
    const t = await tenant();
    setChatTransportForTests(async () => ({ text: "Sorry, I cannot." }));
    const started = await startStorybookImport(t.p, await storybookPdf());
    // The first attempt hands back to the queue; the last one gives up with a plain reason.
    await assert.rejects(() => runStorybookImport(started.id, { characters: true }, false));
    await runStorybookImport(started.id, { characters: true }, true);
    const failed = await getStory(t.p, started.id);
    assert.equal(failed.status, "FAILED");
    assert.match(failed.error ?? "", /could not be read/);

    setChatTransportForTests(async () => ({ text: JSON.stringify(ANSWER) }));
    const again = await retryStorybookImport(t.p, started.id);
    assert.equal(again.status, "IMPORTING");
    await runStorybookImport(started.id, { characters: false }, false);
    const read = await getStory(t.p, started.id);
    assert.equal(read.status, "READY");
    assert.equal(read.characterIds.length, 0, "without character rights the cast stays in the book only");
    assert.equal(read.book?.characters.length, 2);
  });

  it("reads a storyboard from its text when no picture reader answers", async () => {
    const t = await tenant();
    calls = [];
    setChatTransportForTests(async (call) => {
      calls.push(call);
      if (call.vision) throw Object.assign(new Error("content safety screening is temporarily unavailable"), { name: "AiUnavailableError" });
      return { text: JSON.stringify(ANSWER) };
    });
    const started = await startStorybookImport(t.p, await storybookPdf("story"));
    await runStorybookImport(started.id, { characters: true }, false);
    const story = await getStory(t.p, started.id);
    assert.equal(story.status, "READY", story.error ?? "");
    assert.equal(calls.length, 2, "pictures first, then the text");
    assert.equal(calls[1]!.vision, false);
    assert.equal(calls[0]!.modelFor?.nvidia, IMPORT_VISION_MODEL, "pictures go to NVIDIA's picture model wherever NVIDIA comes in");
    assert.equal(calls[1]!.modelFor?.nvidia, IMPORT_TEXT_MODEL, "the text read names its NVIDIA model");
    assert.equal(calls[1]!.thinking, false);
    assert.equal(calls[1]!.messages[0]!.images?.length ?? 0, 0);
    assert.match(calls[1]!.messages[0]!.content, /Pictures on it: 1: from \d+% to \d+% down/);
    // Only the picture named by number is used; the box was a guess at a picture never seen.
    assert.equal(story.scenes[0]!.picture?.status, "READY");
    assert.equal(story.scenes[1]!.picture, null);
    // The cast arrives, without portraits.
    assert.equal(story.characterIds.length, 2);
    assert.equal(await db.characterImage.count({ where: { characterId: { in: story.characterIds } } }), 0);

    // Their faces are found in the book's own pictures next, by themselves.
    assert.ok(await db.job.findFirst({ where: { type: "story.cast-faces", organizationId: t.org.id, status: "QUEUED" } }));
    calls = [];
    setChatTransportForTests(async (call) => {
      calls.push(call);
      return { text: '{"faces":[{"name":"Amara","picture":1,"box":[100,50,400,300]},{"name":"Nobody","picture":1,"box":[1,1,90,90]}]}' };
    });
    assert.deepEqual(await runCastFaces(started.id), { found: 1, wanted: 2 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.vision, true);
    assert.equal(calls[0]!.modelFor?.nvidia, IMPORT_VISION_MODEL);
    assert.equal(calls[0]!.seedBackup, true, "BytePlus Seed reads the pictures when the others cannot");
    assert.equal(calls[0]!.messages[0]!.images?.length, 1, "the one scene picture the book has");
    assert.match(calls[0]!.messages[0]!.content, /Picture 1 \(768x432\), scene 1: The Lab; the scene names Amara/);
    assert.match(calls[0]!.messages[0]!.content, /- Kivuli: A black drongo/);
    const [amara, kivuli] = await Promise.all(
      ["Amara", "Kivuli"].map((name) => db.character.findFirstOrThrow({ where: { id: { in: story.characterIds }, name }, include: { images: true } })),
    );
    assert.equal(amara!.images.length, 1);
    assert.equal(kivuli!.images.length, 0, "a character the reader did not find stays without a face");
    const face = await sharp(resolveKey(amara!.images[0]!.storageKey)).metadata();
    // The box on the 768-wide view, grown 15% each side, as pixels of the 800-wide picture.
    assert.ok(face.width! > 300 && face.width! < 420 && face.height! > 250 && face.height! < 360, `${face.width}x${face.height}`);
    // Only those still without a face are looked for again.
    calls = [];
    setChatTransportForTests(async (call) => (calls.push(call), { text: "{}" }));
    assert.deepEqual(await runCastFaces(started.id), { found: 0, wanted: 1 });
    assert.match(calls[0]!.messages[0]!.content, /Characters to find:\n- Kivuli/);
    // Seed answers on its 0-1000 grid: the same box as Amara's, once moved to the 768x432 view.
    setChatTransportForTests(async () => ({ provider: "byteplus", text: '{"faces":[{"name":"Kivuli","picture":1,"box":[130,116,521,694]}]}' }));
    assert.deepEqual(await runCastFaces(started.id), { found: 1, wanted: 1 });
    const crow = await db.characterImage.findFirstOrThrow({ where: { characterId: kivuli!.id } });
    const seen = await sharp(resolveKey(crow.storageKey)).metadata();
    assert.ok(seen.width! > 300 && seen.width! < 420 && seen.height! > 250 && seen.height! < 360, `${seen.width}x${seen.height}`);
    setChatTransportForTests(null);
  });

  it("waits and tries again by itself when drawn pages cannot be read yet", async () => {
    const t = await tenant();
    setChatTransportForTests(async () => {
      throw Object.assign(new Error("timed out"), { name: "AiUnavailableError" });
    });
    const started = await startStorybookImport(t.p, await storybookPdf("none"));
    await runStorybookImport(started.id, { characters: true }, false);
    const waiting = await getStory(t.p, started.id);
    assert.equal(waiting.status, "IMPORTING");
    assert.match(waiting.error ?? "", /tries again by itself/);
    const later = await db.job.findMany({ where: { type: "story.import", organizationId: t.org.id }, orderBy: { createdAt: "asc" } });
    assert.equal(later.length, 2);
    assert.ok(later[1]!.runAt.getTime() > Date.now() + 60 * 60 * 1000, "the next try is hours away");
    assert.equal((later[1]!.payload as { waits?: number }).waits, 1);

    // After the last wait it gives up with a plain reason, and can be read again on request.
    await runStorybookImport(started.id, { characters: true, waits: 12 }, true);
    const failed = await getStory(t.p, started.id);
    assert.equal(failed.status, "FAILED");
    assert.match(failed.error ?? "", /could not be read just now/);
  });

  it("refuses what is not a PDF", async () => {
    const t = await tenant();
    const e = (await rejection(() => startStorybookImport(t.p, new File([new Uint8Array([1, 2, 3, 4, 5, 6])], "x.pdf")))) as { status?: number };
    assert.equal(e?.status, 422);
  });
});
