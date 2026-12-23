import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import type { Principal } from "@/lib/rbac";
import { grantCredits, wallet } from "@/server/credits";
import { requestFilm, runAssemble, updateSceneEdit } from "@/server/film";
import { pollGeneration, submitGeneration } from "@/server/generation";
import { resolveKey } from "@/server/storage";
import { operation, runOperation } from "@/server/public-api";
import {
  chooseDirection,
  createStory,
  getStory,
  listStories,
  produceScene,
  rewriteScene,
  runDevelop,
  runDirections,
  saveStoryCharacter,
  bringCastToLife,
  setPictureStyle,
  updateScene,
} from "@/server/stories";
import { generateFromQuote } from "@/server/studio";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

async function tenant() {
  const org = await makeOrg({ plan: "STARTER" });
  const { user } = await makeUser();
  await addMember(user.id, org.id, "OWNER");
  const p: Principal = { userId: user.id, organizationId: org.id, role: "OWNER", extraPermissions: [], enabledModules: new Set<string>(MODULE_KEYS), mfa: true };
  for (const moduleKey of MODULE_KEYS) {
    await db.organizationModule.upsert({ where: { organizationId_moduleKey: { organizationId: org.id, moduleKey } }, create: { organizationId: org.id, moduleKey, enabled: true }, update: {} });
  }
  await db.$transaction((tx) => grantCredits(tx, { organizationId: org.id, credits: 500, grantKey: `test:${org.id}:${Math.random()}`, note: "test" }));
  return { org, user, p };
}

/** The call is refused with this HTTP status. */
async function refused(fn: () => Promise<unknown>, status: number) {
  const e = (await rejection(fn)) as { status?: number; issues?: unknown };
  // zod errors become 422 in the API layer; here they surface as ZodError.
  assert.equal(e?.status ?? (e?.issues ? 422 : undefined), status, String(e));
}

const credits = async (orgId: string) => (await wallet(orgId)).credits;

const IDEA = "A young Kenyan entrepreneur discovers that her business partner is secretly sabotaging her company.";

describe("Story Studio: idea, directions, storybook, scenes, production", () => {
  let storage: string;
  before(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "stories-"));
    process.env.STORAGE_DIR = storage;
    process.env.SIMULATOR_GEN_MS = "0";
    resetEnvCache();
  });
  after(async () => {
    await rm(storage, { recursive: true, force: true });
  });

  it("goes from an idea to a generated scene clip, with credits only at Generate", async () => {
    const t = await tenant();
    const brand = await db.brand.create({ data: { organizationId: t.org.id, name: "Mama Chai", slug: `mama-${Math.random().toString(36).slice(2, 7)}`, brandNumber: `BRD-${Math.random().toString(36).slice(2, 7)}`, guidelines: { voice: "Warm" } } });

    const created = await createStory(t.p, { idea: IDEA, genres: ["psychological-thriller", "social-satire"], structure: "nonlinear", techniques: ["delayed-revelation"], format: "short", language: "sw-en", brandId: brand.id });
    assert.equal(created.status, "DIRECTIONS");
    assert.equal(created.brand?.name, "Mama Chai");
    const queued = await db.job.findFirst({ where: { type: "story.directions", organizationId: t.org.id } });
    assert.ok(queued, "the directions are written in the worker");

    await runDirections(created.id, false);
    const choosing = await getStory(t.p, created.id);
    assert.equal(choosing.status, "CHOOSING");
    assert.ok(choosing.directions.length >= 3);
    await runDirections(created.id, false); // a second delivery changes nothing
    assert.equal((await getStory(t.p, created.id)).directions.length, choosing.directions.length);

    await refused(() => chooseDirection(t.p, created.id, { index: 7 }), 422);
    const developing = await chooseDirection(t.p, created.id, { index: 1, note: "Set it in Mombasa" });
    assert.equal(developing.status, "DEVELOPING");
    assert.equal(developing.chosenNote, "Set it in Mombasa");
    await runDevelop(created.id, false);

    const ready = await getStory(t.p, created.id);
    assert.equal(ready.status, "READY");
    assert.equal(ready.title, "Silent Partner");
    assert.ok(ready.book?.characters.length);
    assert.equal(ready.scenes.length, 3, "the short format's fewest scenes, from the fixture");
    assert.equal(ready.totalSeconds, 30);
    assert.ok(ready.estimateCredits > 0);
    const usage = await db.aiUsage.findMany({ where: { organizationId: t.org.id }, select: { feature: true } });
    assert.deepEqual(new Set(usage.map((u) => u.feature)), new Set(["story_directions", "story_develop"]), "writing is metered against the AI allowance");

    const scene = ready.scenes[0]!;
    const edited = await updateScene(t.p, created.id, scene.id, { title: "Five a.m.", seconds: 50, dialogue: [{ speaker: "Amina", line: "Nani amechukua pesa?" }] });
    const e0 = edited.scenes[0]!;
    assert.equal(e0.title, "Five a.m.");
    assert.equal(e0.seconds, 30, "a scene is at most one 30-second clip");
    assert.equal(e0.dialogue[0]!.line, "Nani amechukua pesa?");

    const rewritten = await rewriteScene(t.p, created.id, ready.scenes[1]!.id, "make it funnier");
    assert.equal(rewritten.scenes[1]!.title, "The rewrite");
    await refused(() => rewriteScene(t.p, created.id, ready.scenes[1]!.id, "x"), 422);

    const ch = await saveStoryCharacter(t.p, created.id, 0);
    const saved = await db.character.findUniqueOrThrow({ where: { id: ch.id } });
    assert.equal(saved.name, "Amina");
    assert.match(saved.description, /green kitenge blazer/);
    assert.equal(saved.brandId, brand.id);

    // The whole cast: Amina is the one already saved (no copy), the others are added, and each
    // without a picture gets a portrait in the story's look, attached to the character when done.
    const comic = await setPictureStyle(t.p, created.id, "comic");
    assert.equal(comic.controls.pictureStyle, "comic");
    const cast = await bringCastToLife(t.p, created.id);
    // The plan runs one picture at a time here: the first portrait starts, the note says what is left.
    assert.equal(cast.started, 1);
    assert.match(cast.note ?? "", /at a time.*1 portrait started; press again for the other 1/s);
    assert.equal(await db.character.count({ where: { organizationId: t.org.id, name: "Amina" } }), 1, "a character of the same name is reused");
    assert.equal(cast.story.cast.length, ready.book!.characters.length);
    assert.ok(cast.story.cast.every((c) => c.characterId), "every character is mapped to the library");
    assert.ok(cast.story.cast[0]!.drawing);
    assert.equal(cast.story.cast[0]!.characterId, ch.id);
    const portrait = await db.generatedAsset.findFirstOrThrow({ where: { organizationId: t.org.id, metadata: { path: ["attachTo", "id"], equals: ch.id } } });
    assert.match(portrait.prompt, /comic-book portrait.*of Amina/i);
    // Drawn from the comic edition's style pictures, marked as style only for the director.
    const sentFiles = (portrait.metadata as { attachments?: Array<{ key: string; role?: string }> }).attachments ?? [];
    assert.ok(sentFiles.length >= 1 && sentFiles.every((f) => f.role === "style" && f.key.startsWith("platform/story-styles/comic-")), "the portrait goes with the comic style pictures");
    const twice = await bringCastToLife(t.p, created.id);
    assert.equal(twice.started, 0, "portraits being drawn are not drawn again");
    await setPictureStyle(t.p, created.id, "film");
    // Out of the way of the clip below (the plan runs one generation at a time).
    await db.generatedAsset.update({ where: { id: portrait.id }, data: { status: "FAILED", error: "test" } });

    const before = await credits(t.org.id);
    const produced = await produceScene(t.p, created.id, scene.id);
    const again = await produceScene(t.p, created.id, scene.id);
    assert.equal(again.quoteMessageId, produced.quoteMessageId, "asking again returns the same quote until it is generated");
    const ps = produced.story.scenes.find((s) => s.id === scene.id)!;
    assert.ok(ps.quote && !ps.quote.generated && (ps.quote.credits ?? 0) > 0);
    assert.equal(await credits(t.org.id), before, "a quote costs nothing");

    const quote = await db.studioMessage.findUniqueOrThrow({ where: { id: produced.quoteMessageId } });
    const meta = quote.meta as { mode: string; seconds: number; aspectRatio: string; brandId: string; choices: { language: string }; script: { scenes: Array<{ dialogue: Array<{ line: string }> }> } };
    assert.equal(meta.mode, "video");
    assert.equal(meta.seconds, 30);
    assert.equal(meta.aspectRatio, "9:16");
    assert.equal(meta.brandId, brand.id);
    assert.equal(meta.choices.language, "sw-en");
    assert.equal(meta.script.scenes[0]!.dialogue[0]!.line, "Nani amechukua pesa?", "the clip follows the edited scene word for word");
    assert.equal(quote.threadId, produced.story.threadId);

    const generated = await generateFromQuote(t.org.id, t.user.id, produced.quoteMessageId);
    await submitGeneration(generated.asset!.id, false);
    await pollGeneration(generated.asset!.id, 0);
    const done = await getStory(t.p, created.id);
    const d0 = done.scenes.find((s) => s.id === scene.id)!;
    assert.equal(d0.quote?.generated, true);
    assert.equal(d0.asset?.status, "READY");
    assert.ok(d0.asset?.fileUrl);
    assert.ok((await credits(t.org.id)) < before, "Generate spends the quoted credits");

    const take2 = await produceScene(t.p, created.id, scene.id, { again: true });
    assert.notEqual(take2.quoteMessageId, produced.quoteMessageId, "another take is a new quote");

    const list = await listStories(t.org.id);
    assert.equal(list[0]?.id, created.id);
    assert.equal(list[0]?.scenes, 3);
  });

  const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
  it("joins the scene clips into one film with captions, trims and a library asset", { skip: hasFfmpeg ? false : "ffmpeg is not installed here" }, async () => {
    const t = await tenant();
    const s = await createStory(t.p, { idea: IDEA, genres: ["african-comedy"], format: "ad", language: "sw-en" });
    await runDirections(s.id, false);
    await chooseDirection(t.p, s.id, { index: 0 });
    await runDevelop(s.id, false);
    const ready = await getStory(t.p, s.id);
    assert.equal(ready.scenes.length, 2);

    // Not every included scene has a clip yet: refused, with the scene named.
    const refusedFilm = (await rejection(() => requestFilm(t.p, s.id))) as Error;
    assert.match(refusedFilm.message, /scenes? 1, 2/);

    for (const sc of ready.scenes) {
      const q = await produceScene(t.p, s.id, sc.id);
      const g = await generateFromQuote(t.org.id, t.user.id, q.quoteMessageId);
      await submitGeneration(g.asset!.id, false);
      await pollGeneration(g.asset!.id, 0);
    }
    await updateSceneEdit(t.p, s.id, ready.scenes[0]!.id, { trimStart: 1 });
    const before = await credits(t.org.id);

    const queued = await requestFilm(t.p, s.id, { burnCaptions: true });
    assert.equal(queued.status, "ASSEMBLING");
    await refused(() => requestFilm(t.p, s.id), 409);
    await runAssemble(s.id, false);

    const done = await getStory(t.p, s.id);
    assert.equal(done.film?.status, "READY", done.film?.error ?? "");
    assert.ok(done.film?.asset?.fileUrl);
    assert.equal(done.film?.hasCaptions, true);
    assert.equal(done.film?.burnCaptions, true);
    assert.ok(Math.abs((done.film?.seconds ?? 0) - 9) < 0.3, `two 5-second clips, 1 s trimmed from the first: ${done.film?.seconds}`);
    const asset = await db.generatedAsset.findUniqueOrThrow({ where: { id: done.film!.asset!.id } });
    assert.equal(asset.status, "READY");
    assert.equal(asset.tokensCharged, 0);
    assert.equal(asset.aspectRatio, "9:16");
    assert.ok((await stat(resolveKey(asset.storageKey!))).size > 10_000);
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height:format=duration", "-of", "json", resolveKey(asset.storageKey!)], { encoding: "utf8" });
    const j = JSON.parse(probe.stdout) as { streams: Array<{ width?: number; height?: number }>; format: { duration: string } };
    assert.ok(j.streams.some((x) => x.width === 1080 && x.height === 1920), "framed vertical");
    assert.ok(Math.abs(Number(j.format.duration) - 9) < 0.5, `about 9 seconds, got ${j.format.duration}`);
    const md = asset.metadata as { captionsKey: string; vttKey: string };
    assert.match(await import("node:fs/promises").then((fs) => fs.readFile(resolveKey(md.vttKey), "utf8")), /^WEBVTT/);
    assert.equal(await credits(t.org.id), before, "a film costs no credits");

    // Leaving a scene out is a new, shorter cut.
    await updateSceneEdit(t.p, s.id, ready.scenes[1]!.id, { include: false });
    await requestFilm(t.p, s.id);
    await runAssemble(s.id, false);
    const cut2 = await getStory(t.p, s.id);
    assert.ok(Math.abs((cut2.film?.seconds ?? 0) - 4) < 0.3, `one trimmed clip: ${cut2.film?.seconds}`);
    assert.notEqual(cut2.film?.asset?.id, done.film?.asset?.id);
  });

  it("keeps one team's stories from another and refuses bad input", async () => {
    const a = await tenant();
    const b = await tenant();
    const s = await createStory(a.p, { idea: IDEA, genres: ["mystery"] });
    await refused(() => getStory(b.p, s.id), 404);
    await refused(() => createStory(a.p, { idea: IDEA, genres: [] }), 422);
    const otherBrand = await db.brand.create({ data: { organizationId: b.org.id, name: "Other", slug: `o-${Math.random().toString(36).slice(2, 7)}`, brandNumber: `BRD-${Math.random().toString(36).slice(2, 7)}` } });
    await refused(() => createStory(a.p, { idea: IDEA, genres: ["mystery"], brandId: otherBrand.id }), 422);
    await refused(() => produceScene(a.p, s.id, "nope"), 409);
  });

  it("fails with a reason the person can act on, after the retry", async () => {
    const t = await tenant();
    const s = await createStory(t.p, { idea: `${IDEA} [story-fail]`, genres: ["cinematic-drama"] });
    await assert.rejects(runDirections(s.id, false), /UNUSABLE_ANSWER/, "the first attempt is retried by the queue");
    await runDirections(s.id, true);
    const failed = await getStory(t.p, s.id);
    assert.equal(failed.status, "FAILED");
    assert.match(failed.error ?? "", /Try again/);
  });

  it("is the same through the public API and MCP operations", async () => {
    const t = await tenant();
    const call = (name: string, body: Record<string, unknown>, params: Record<string, string> = {}) =>
      runOperation(operation(name), {
        principal: t.p,
        request: new Request("http://localhost/api/v1/x", { method: operation(name).method, ...(operation(name).method === "GET" ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) }),
        params,
        searchParams: new URLSearchParams(operation(name).method === "GET" ? (body as Record<string, string>) : {}),
      });
    const options = (await call("list_story_options", {})) as { genres: unknown[]; structures: unknown[]; formats: unknown[] };
    assert.equal(options.genres.length, 21);
    const created = (await call("create_story", { idea: IDEA, genres: ["african-comedy"], format: "ad" })) as { story: { id: string; status: string } };
    assert.equal(created.story.status, "DIRECTIONS");
    await runDirections(created.story.id, false);
    await call("choose_story_direction", { index: 0 }, { id: created.story.id });
    await runDevelop(created.story.id, false);
    const got = (await call("get_story", {}, { id: created.story.id })) as { story: { status: string; scenes: Array<{ id: string }> } };
    assert.equal(got.story.status, "READY");
    assert.equal(got.story.scenes.length, 2, "the ad format's fewest scenes");
    const produced = (await call("produce_story_scene", {}, { id: created.story.id, sceneId: got.story.scenes[0]!.id })) as { quoteMessageId: string; credits: number };
    assert.ok(produced.quoteMessageId);
    assert.ok(produced.credits > 0);
  });
});
