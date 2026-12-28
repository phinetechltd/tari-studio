import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import type { Principal } from "@/lib/rbac";
import { grantCredits, wallet } from "@/server/credits";
import { addSceneInsert, requestFilm, runAssemble, updateSceneEdit } from "@/server/film";
import { pollGeneration, submitGeneration } from "@/server/generation";
import { chooseDirection, createStory, drawAllScenes, generateAllScenes, getStory, produceAllScenes, runAfterTheme, runDevelop, runDirections } from "@/server/stories";
import { storybookFile } from "@/server/storybook-export";
import { threadDetail } from "@/server/studio";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

async function tenant(credits = 800) {
  const org = await makeOrg({ plan: "STARTER" });
  const { user } = await makeUser();
  await addMember(user.id, org.id, "OWNER");
  const p: Principal = { userId: user.id, organizationId: org.id, role: "OWNER", extraPermissions: [], enabledModules: new Set<string>(MODULE_KEYS), mfa: true };
  for (const moduleKey of MODULE_KEYS) {
    await db.organizationModule.upsert({ where: { organizationId_moduleKey: { organizationId: org.id, moduleKey } }, create: { organizationId: org.id, moduleKey, enabled: true }, update: {} });
  }
  await db.$transaction((tx) => grantCredits(tx, { organizationId: org.id, credits, grantKey: `test:${org.id}:${Math.random()}`, note: "test" }));
  // A paid plan that renders several at once (Max: 8), so a whole story's batch starts together.
  const now = new Date();
  await db.subscription.create({ data: { organizationId: org.id, plan: "MAX", cycle: "MONTHLY", status: "ACTIVE", paymentMethod: "MPESA", currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000) } });
  return { org, user, p };
}

const credits = async (orgId: string) => (await wallet(orgId)).credits;

async function finishAll(ids: string[]) {
  for (const id of ids) {
    await submitGeneration(id, false);
    await pollGeneration(id, 0);
  }
}

async function readyStory(t: Awaited<ReturnType<typeof tenant>>) {
  const created = await createStory(t.p, { idea: "A young Kenyan entrepreneur discovers that her business partner is secretly sabotaging her company.", genres: ["psychological-thriller"], structure: "nonlinear", techniques: [], format: "short", language: "en-KE" });
  await runDirections(created.id, false);
  await chooseDirection(t.p, created.id, { index: 0 });
  await runDevelop(created.id, false);
  return getStory(t.p, created.id);
}

describe("Story Studio: storybook first, every scene at once, your own media in the film, and on to the Studio", () => {
  let storage: string;
  before(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "story-book-"));
    process.env.STORAGE_DIR = storage;
    process.env.SIMULATOR_GEN_MS = "0";
    resetEnvCache();
  });
  after(async () => {
    await rm(storage, { recursive: true, force: true });
  });

  it("goes from the storybook (PDF and Word) to drawn scenes, made clips, a film with inserts, and the Studio", async () => {
    const t = await tenant();
    const story = await readyStory(t);
    assert.equal(story.status, "READY");
    const n = story.scenes.length;

    // 1. The storybook, before anything is made.
    const pdf = await storybookFile(t.p, story.id, "pdf");
    assert.equal(Buffer.from(pdf.bytes.subarray(0, 5)).toString(), "%PDF-");
    assert.match(pdf.fileName, /\.pdf$/);
    const docx = await storybookFile(t.p, story.id, "docx");
    assert.equal(Buffer.from(docx.bytes.subarray(0, 2)).toString(), "PK", "a Word file is a zip");
    assert.equal(docx.mimeType, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");

    // 2. Draw every scene: one check; the theme picture first, then every scene drawn from it.
    const before = await credits(t.org.id);
    const drawn = await drawAllScenes(t.p, story.id);
    assert.equal(drawn.started, 1, "the theme picture starts first");
    assert.match(drawn.note ?? "", /theme picture is drawn first/);
    assert.ok(drawn.story.theme && drawn.story.theme.source === "made" && drawn.story.scenes.every((s) => !s.picture), "the scenes wait for it");
    const themeId = drawn.story.theme!.id;
    await finishAll([themeId]);
    const job = await db.job.findFirst({ where: { type: "story.after-theme", organizationId: t.org.id } });
    assert.deepEqual((job?.payload as { assetId?: string } | null)?.assetId, themeId, "a finished theme picture starts the scenes");
    await runAfterTheme(themeId);
    const following = await getStory(t.p, story.id);
    assert.equal(following.theme?.status, "READY");
    assert.ok(following.scenes.every((s) => s.picture?.status === "GENERATING"), "every waiting scene is being drawn");
    assert.equal(await credits(t.org.id), before - drawn.story.themeCredits - following.scenes.reduce((a, s) => a + s.pictureCredits, 0));
    const themeAsset = await db.generatedAsset.findUniqueOrThrow({ where: { id: themeId } });
    for (const s of following.scenes) {
      const pic = await db.generatedAsset.findUniqueOrThrow({ where: { id: s.picture!.id } });
      const m = pic.metadata as { mode?: string; attachments?: Array<{ key: string }> };
      if (m.mode === "image-edit") assert.equal(m.attachments?.at(-1)?.key, themeAsset.storageKey, "the theme picture goes last, as the look to match");
    }
    const pictureIds = following.scenes.map((s) => s.picture!.id);
    await finishAll(pictureIds);
    await runAfterTheme(themeId); // a second run draws nothing new
    assert.ok((await getStory(t.p, story.id)).scenes.every((s) => s.picture?.id && pictureIds.includes(s.picture.id)));
    const again = await drawAllScenes(t.p, story.id);
    assert.equal(again.started, 0, "every scene already has a picture");

    // The book now carries the pictures.
    const withPictures = await storybookFile(t.p, story.id, "pdf");
    assert.ok(withPictures.bytes.length > pdf.bytes.length + 10_000, "the PDF holds the scene pictures");

    // 3. Price every scene (free), then make them all with one press.
    const beforeQuotes = await credits(t.org.id);
    const priced = await produceAllScenes(t.p, story.id);
    assert.equal(priced.started, n);
    assert.ok(priced.credits > 0);
    assert.equal(await credits(t.org.id), beforeQuotes, "pricing is free");
    assert.ok(priced.story.scenes.every((s) => s.startsFromPicture), "each clip starts from its picture");
    const made = await generateAllScenes(t.p, story.id);
    assert.equal(made.started, n);
    assert.equal(await credits(t.org.id), beforeQuotes - priced.credits);
    await finishAll(made.story.scenes.map((s) => s.asset!.id));
    const clips = await getStory(t.p, story.id);
    assert.ok(clips.scenes.every((s) => s.asset?.status === "READY"));

    // 4. Your own picture into scene 1 at 2 s, and scene 2's clip from the library after scene 1's clip.
    const poster = await readFile(path.join("public", "showcase", "tari-poster.jpg"));
    const s1 = clips.scenes[0]!;
    await addSceneInsert(t.p, story.id, s1.id, { file: new File([new Uint8Array(poster)], "poster.jpg", { type: "image/jpeg" }), at: 2, seconds: 2 });
    await addSceneInsert(t.p, story.id, s1.id, { assetId: clips.scenes[1]!.asset!.id, seconds: 1.5 });
    let edited = await getStory(t.p, story.id);
    assert.deepEqual(edited.scenes[0]!.inserts.map((x) => [x.kind, x.at, x.seconds]), [["IMAGE", 2, 2], ["VIDEO", null, 1.5]]);
    assert.match(edited.scenes[0]!.inserts[0]!.url, new RegExp(`/api/stories/${story.id}/scenes/${s1.id}/inserts/`));

    // Moving an insert keeps what it plays: the file cannot be re-pointed through the edit.
    const picture = edited.scenes[0]!.inserts[0]!;
    await updateSceneEdit(t.p, story.id, s1.id, { inserts: [{ id: picture.id, at: 1, ref: "stories/other-org/x.png", source: "upload" }, { id: edited.scenes[0]!.inserts[1]!.id }] });
    const row = await db.storyScene.findUniqueOrThrow({ where: { id: s1.id } });
    const stored = (row.edit as { inserts: Array<{ id: string; at: number | null; ref: string }> }).inserts;
    assert.equal(stored[0]!.at, 1);
    assert.match(stored[0]!.ref, new RegExp(`^stories/${t.org.id}/${story.id}/inserts/`));

    // Another team's library is out of reach.
    const other = await tenant();
    const theirs = await db.generatedAsset.create({ data: { organizationId: other.org.id, status: "READY", mediaType: "IMAGE", model: "x", prompt: "theirs", requestId: `x_${Date.now()}`, createdById: other.user.id, storageKey: "assets/x.png" } });
    const foreign = await rejection(() => addSceneInsert(t.p, story.id, s1.id, { assetId: theirs.id }));
    assert.ok(foreign instanceof ApiError && foreign.status === 422);

    // 5. The film: scene 1 is cut at 1 s for the picture, then its clip carries on, then the library clip.
    await requestFilm(t.p, story.id, { burnCaptions: false });
    await runAssemble(story.id, false);
    edited = await getStory(t.p, story.id);
    assert.equal(edited.film?.status, "READY", edited.film?.error ?? "");
    // The simulator's sample clip is 5 s whatever length was asked; the inserts add 2 s (picture) and 1.5 s (clip).
    const expected = n * 5 + 2 + 1.5;
    assert.ok(Math.abs((edited.film!.seconds ?? 0) - expected) <= 1, `the film is about ${expected} s (got ${edited.film!.seconds})`);

    // 6. On to the Studio: the film is a result in the story's project.
    const studio = await threadDetail(t.org.id, edited.threadId!, t.user.id);
    const filmMessage = studio.messages.find((m) => m.asset?.id === edited.film!.asset!.id);
    assert.ok(filmMessage, "the film is in the Studio project");
    assert.equal(filmMessage!.asset!.canDerive, true, "and can be built on there");
  });

  it("makes a scene from your own media alone, and refuses a batch the credits cannot cover", async () => {
    const t = await tenant(3);
    const story = await readyStory(t);
    const refused = await rejection(() => drawAllScenes(t.p, story.id));
    assert.ok(refused instanceof ApiError && refused.code === "INSUFFICIENT_CREDITS" && /needs \d+ credits; you have 3/.test(refused.message));

    // A scene with no clip, made of a picture you put in; the others left out.
    const poster = await readFile(path.join("public", "showcase", "tari-poster.jpg"));
    for (const s of story.scenes.slice(1)) await updateSceneEdit(t.p, story.id, s.id, { include: false });
    const missing = await rejection(() => requestFilm(t.p, story.id));
    assert.match(String((missing as Error).message), /put a picture or clip of your own/);
    await addSceneInsert(t.p, story.id, story.scenes[0]!.id, { file: new File([new Uint8Array(poster)], "poster.jpg", { type: "image/jpeg" }), seconds: 2 });
    await requestFilm(t.p, story.id);
    await runAssemble(story.id, false);
    const done = await getStory(t.p, story.id);
    assert.equal(done.film?.status, "READY", done.film?.error ?? "");
    assert.ok(done.threadId, "a Studio project is made for the film");
  });
});
