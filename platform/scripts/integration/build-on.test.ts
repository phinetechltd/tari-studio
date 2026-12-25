import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { ApiError } from "@/lib/api";
import { defaultAssistantConfig } from "@/lib/assistant-config";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import type { Principal } from "@/lib/rbac";
import { aiPictures, aiPictureSchema } from "@/server/ai-pictures";
import { applyProposal, runToolCall, type ToolContext } from "@/server/assistant-tools";
import { grantCredits, wallet } from "@/server/credits";
import { assetView, pollGeneration, submitGeneration } from "@/server/generation";
import { unavailableModes } from "@/server/higgsfield";
import { chooseDirection, createScenePicture, createStory, getStory, produceScene, runAfterTheme, runDevelop, runDirections } from "@/server/stories";
import { createThread, deriveQuote, generateFromQuote, postMessage, threadDetail, updateQuote, type QuoteMeta } from "@/server/studio";

import { addMember, makeOrg, makeUser, rejection } from "./_helpers";

async function tenant() {
  const org = await makeOrg({ plan: "STARTER" });
  const { user } = await makeUser();
  await addMember(user.id, org.id, "OWNER");
  const p: Principal = { userId: user.id, organizationId: org.id, role: "OWNER", extraPermissions: [], enabledModules: new Set<string>(MODULE_KEYS), mfa: true };
  for (const moduleKey of MODULE_KEYS) {
    await db.organizationModule.upsert({ where: { organizationId_moduleKey: { organizationId: org.id, moduleKey } }, create: { organizationId: org.id, moduleKey, enabled: true }, update: {} });
  }
  await db.$transaction((tx) => grantCredits(tx, { organizationId: org.id, credits: 800, grantKey: `test:${org.id}:${Math.random()}`, note: "test" }));
  return { org, user, p };
}
type Tenant = Awaited<ReturnType<typeof tenant>>;

const credits = async (orgId: string) => (await wallet(orgId)).credits;

/** Runs the worker steps for an asset and returns it. */
async function finish(assetId: string) {
  await submitGeneration(assetId, false);
  await pollGeneration(assetId, 0);
  return db.generatedAsset.findUniqueOrThrow({ where: { id: assetId } });
}

async function generate(t: Tenant, quoteId: string) {
  const g = await generateFromQuote(t.org.id, t.user.id, quoteId);
  return finish(g.asset!.id);
}

async function brand(t: Tenant) {
  return db.brand.create({
    data: { organizationId: t.org.id, name: "Mama Chai", slug: `mama-${Math.random().toString(36).slice(2, 7)}`, brandNumber: `BRD-${Math.random().toString(36).slice(2, 7)}`, slogan: "Fresh every morning", guidelines: { voice: "Warm", colors: "green and gold" } },
  });
}

describe("building on results, assistant hand-offs, scene and brand pictures", () => {
  let storage: string;
  before(async () => {
    storage = await mkdtemp(path.join(os.tmpdir(), "build-on-"));
    process.env.STORAGE_DIR = storage;
    process.env.SIMULATOR_GEN_MS = "0";
    resetEnvCache();
  });
  after(async () => {
    process.env.GENERATION_PROVIDER = "simulator";
    resetEnvCache();
    await rm(storage, { recursive: true, force: true });
  });

  it("builds a video, a change and a variation on a finished picture, and a longer clip and a change on a video", async () => {
    const t = await tenant();
    const b = await brand(t);
    const thread = await createThread(t.org.id, t.user.id);
    const [, q] = await postMessage(t.org.id, thread.id, "/image steaming chai on a market table", { context: { brandId: b.id, startImage: null } });
    const img = await generate(t, q!.id);
    assert.equal(img.status, "READY");
    assert.equal(img.url, null, "the simulator keeps only our copy: building on it must not need a provider link");
    assert.equal(assetView(img).canDerive, true);

    for (const action of ["animate", "change-image", "variation"] as const) {
      const before = await credits(t.org.id);
      const quote = await deriveQuote(t.org.id, t.user.id, img.id, action);
      const meta = quote.meta as QuoteMeta;
      assert.equal(meta.parentAssetId, img.id, action);
      assert.equal(meta.buildOn, action);
      assert.equal(meta.brandId, b.id, "the brand comes along");
      assert.match(meta.prompt, /steaming chai on a market table/, "the earlier words are prefilled");
      assert.equal(await credits(t.org.id), before, "a quote costs nothing");
      const made = await generate(t, quote.id);
      assert.equal(made.status, "READY", `${action}: ${made.error ?? ""}`);
      assert.equal(made.parentAssetId, img.id);
      assert.ok((await credits(t.org.id)) < before, "Generate charges");
    }

    const [, vq] = await postMessage(t.org.id, thread.id, "/video a tea seller pours chai, 5 seconds", { context: { startImage: null } });
    const clip = await generate(t, vq!.id);
    assert.equal(clip.status, "READY");
    for (const action of ["extend", "change-video"] as const) {
      const quote = await deriveQuote(t.org.id, t.user.id, clip.id, action);
      const made = await generate(t, quote.id);
      assert.equal(made.status, "READY", `${action}: ${made.error ?? ""}`);
      assert.equal(made.mediaType, "VIDEO");
    }
    const detail = await threadDetail(t.org.id, thread.id, t.user.id);
    assert.ok(detail.messages.filter((m) => m.asset?.parentAssetId).length >= 5, "the thread shows what each one was built on");

    // The wrong kind of result is refused in words.
    const wrong = await rejection(() => deriveQuote(t.org.id, t.user.id, clip.id, "animate"));
    assert.ok(wrong instanceof ApiError && /finished image/.test(wrong.message));
  });

  it("carries the project's earlier media when the words point back, and removes one with a click", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const [, q] = await postMessage(t.org.id, thread.id, "/image a woman in a yellow raincoat selling chai", { context: { startImage: null } });
    const img = await generate(t, q!.id);

    const [, back] = await postMessage(t.org.id, thread.id, "/image the same woman, now at a matatu stage");
    const meta = back!.meta as QuoteMeta;
    assert.equal(meta.attachments?.length, 1);
    assert.equal(meta.attachments![0]!.fromProject, true);
    assert.equal(meta.attachments![0]!.kind, "IMAGE");
    assert.equal(meta.mode, "image-edit", "a picture made from the earlier one");
    assert.match(meta.refsNote ?? "", /You said “the same woman”, so the latest picture from this project goes with it/);
    const copy = await db.studioAttachment.findUniqueOrThrow({ where: { id: meta.attachments![0]!.id } });
    assert.ok(copy.storageKey.includes(`ref-${img.id}`), "the earlier result, copied into the project once");

    // Asking again reuses the same copy.
    const [, again] = await postMessage(t.org.id, thread.id, "/image that woman again, smiling");
    assert.equal((again!.meta as QuoteMeta).attachments![0]!.id, copy.id);

    // One click takes it off: the quote goes back to a picture from words.
    const removed = await updateQuote(t.org.id, back!.id, { removeAttachment: copy.id });
    assert.equal(removed.meta?.attachments?.length, 0);
    assert.equal(removed.meta?.mode, "image");
    assert.equal(removed.meta?.refsNote, null);

    const made = await generate(t, again!.id);
    assert.equal(made.status, "READY", made.error ?? "");

    // Plain words carry nothing.
    const [, plain] = await postMessage(t.org.id, thread.id, "/image a matatu at dawn");
    assert.equal((plain!.meta as QuoteMeta).attachments, undefined);
  });

  it("refuses extend and video edit on a BytePlus model without clips, with a plain message, before anything is charged", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const [, vq] = await postMessage(t.org.id, thread.id, "/video a tea seller pours chai, 5 seconds", { context: { startImage: null } });
    const clip = await generate(t, vq!.id);
    const quote = await deriveQuote(t.org.id, t.user.id, clip.id, "extend");
    process.env.GENERATION_PROVIDER = "byteplus";
    // A Seedance 1 model takes no clips; Seedance 2 would make both of these.
    process.env.BYTEPLUS_VIDEO_MODEL = "seedance-1-0-pro-250528";
    resetEnvCache();
    try {
      assert.deepEqual(unavailableModes().sort(), ["edit", "extend"]);
      const before = await credits(t.org.id);
      const refusedQuote = await rejection(() => deriveQuote(t.org.id, t.user.id, clip.id, "change-video"));
      assert.ok(refusedQuote instanceof ApiError && refusedQuote.code === "MODE_UNAVAILABLE" && /not available right now/.test(refusedQuote.message));
      // A quote made before the switch is refused at Generate, and nothing is charged.
      const refusedGen = await rejection(() => generateFromQuote(t.org.id, t.user.id, quote.id));
      assert.ok(refusedGen instanceof ApiError && refusedGen.code === "MODE_UNAVAILABLE");
      assert.equal(await credits(t.org.id), before);
    } finally {
      process.env.GENERATION_PROVIDER = "simulator";
      delete process.env.BYTEPLUS_VIDEO_MODEL;
      resetEnvCache();
    }
  });

  it("lets the assistant write a script and send it to the Studio as a quote, charged only at Generate", async () => {
    const t = await tenant();
    const b = await brand(t);
    const ctx: ToolContext = { principal: t.p, organizationId: t.org.id, tier: "free", pictures: [] };
    const cfg = defaultAssistantConfig();
    const script = {
      title: "Fresh every morning",
      scenes: [
        { start: 0, end: 5, visual: "A shopkeeper opens her stall at sunrise", onScreenText: ["Fresh every morning"] },
        { start: 5, end: 10, visual: "A customer pays with M-Pesa", voiceover: "Fresh, fast, fair." },
      ],
    };
    const written = await runToolCall(ctx, cfg, "write_script", { script, seconds: 15 });
    assert.equal(written.kind, "text");
    assert.match((written as { text: string }).text, /2 scenes, 10 seconds/);
    const concept = await runToolCall(ctx, cfg, "draft_concept", { title: "Morning rush", hook: "An alarm at dawn", idea: "A quick, funny ad about fresh chai.", visuals: ["Alarm", "A dash to the stall"] });
    assert.equal(concept.kind, "text");

    const before = await credits(t.org.id);
    const out = await runToolCall(ctx, cfg, "send_to_studio", { mode: "video", prompt: "Fresh chai ad for Mama Chai", aspectRatio: "9:16", brandId: b.id, script });
    assert.equal(out.kind, "proposal", JSON.stringify(out));
    const proposal = (out as { proposal: { args: Record<string, unknown>; summary: string } }).proposal;
    assert.match(proposal.summary, /10-second 9:16 video that follows the script/);
    assert.match(proposal.summary, /Uses: brand Mama Chai/);
    const other = await tenant();
    const foreign = await runToolCall({ ...ctx, principal: other.p, organizationId: other.org.id }, cfg, "send_to_studio", { prompt: "Fresh chai ad", brandId: b.id });
    assert.equal(foreign.kind, "error", "another team's brand is refused");

    const applied = await applyProposal(ctx, cfg, "send_to_studio", proposal.args);
    assert.equal(await credits(t.org.id), before, "Apply prepares; nothing is charged");
    const threadId = new URL(applied.href!, "http://x").searchParams.get("project")!;
    const detail = await threadDetail(t.org.id, threadId, t.user.id);
    const quote = detail.messages.find((m) => m.kind === "QUOTE")!;
    assert.ok(detail.messages.some((m) => m.kind === "SCRIPT"), "the script card comes along");
    assert.equal(quote.meta?.brandId, b.id);
    assert.equal(quote.meta?.aspectRatio, "9:16");
    assert.equal(quote.meta?.script?.scenes.length, 2);
    const made = await generate(t, quote.id);
    assert.equal(made.status, "READY", made.error ?? "");
    assert.ok((await credits(t.org.id)) < before);

    const image = await runToolCall(ctx, cfg, "send_to_studio", { mode: "image", prompt: "A poster of steaming chai", aspectRatio: "4:3" });
    assert.equal(image.kind, "proposal");
    const imgApplied = await applyProposal(ctx, cfg, "send_to_studio", (image as { proposal: { args: Record<string, unknown> } }).proposal.args);
    const imgDetail = await threadDetail(t.org.id, new URL(imgApplied.href!, "http://x").searchParams.get("project")!, t.user.id);
    const imgQuote = imgDetail.messages.find((m) => m.kind === "QUOTE")!;
    assert.equal(imgQuote.meta?.mode, "image");
    assert.equal(imgQuote.meta?.aspectRatio, "4:3");
  });

  it("creates a picture for a story scene and starts the scene's clip from it", async () => {
    const t = await tenant();
    const created = await createStory(t.p, { idea: "A young Kenyan entrepreneur discovers that her business partner is secretly sabotaging her company.", genres: ["psychological-thriller"], structure: "nonlinear", techniques: [], format: "short", language: "en-KE" });
    await runDirections(created.id, false);
    await chooseDirection(t.p, created.id, { index: 0 });
    await runDevelop(created.id, false);
    const ready = await getStory(t.p, created.id);
    const scene = ready.scenes[0]!;
    assert.equal(scene.picture, null, "no picture yet");
    assert.ok(scene.pictureCredits > 0);

    const before = await credits(t.org.id);
    // The first picture of a story draws its theme picture first; the scene is drawn to match it.
    const first = await createScenePicture(t.p, created.id, scene.id);
    assert.equal(first.scenes[0]!.picture, null, "the scene waits for the theme picture");
    assert.equal(first.theme?.status, "GENERATING");
    const theme = await db.generatedAsset.findUniqueOrThrow({ where: { id: first.theme!.id } });
    assert.match(theme.prompt, /key art of/);
    await finish(theme.id);
    await runAfterTheme(theme.id);
    const drawing = await getStory(t.p, created.id);
    assert.equal(drawing.scenes[0]!.picture?.status, "GENERATING");
    assert.equal(drawing.scenes[1]!.picture, null, "only the scene that was asked for");
    assert.equal(await credits(t.org.id), before - first.themeCredits - drawing.scenes[0]!.pictureCredits, "the price on the button: the theme picture and the scene");
    const asset = await db.generatedAsset.findUniqueOrThrow({ where: { id: drawing.scenes[0]!.picture!.id } });
    assert.match(asset.prompt, /A single cinematic still from scene 1 of/);
    assert.equal(asset.aspectRatio, "9:16", "the story's shape");
    await finish(asset.id);

    const withPicture = await getStory(t.p, created.id);
    assert.equal(withPicture.scenes[0]!.picture?.status, "READY");
    assert.ok(withPicture.scenes[0]!.picture?.fileUrl);
    assert.equal(withPicture.scenes[1]!.picture, null, "the picture belongs to its scene only");

    const produced = await produceScene(t.p, created.id, scene.id);
    const quote = await db.studioMessage.findUniqueOrThrow({ where: { id: produced.quoteMessageId } });
    const meta = quote.meta as unknown as QuoteMeta;
    assert.equal(meta.mode, "animate");
    assert.equal(meta.parentAssetId, asset.id, "the clip starts from the scene's picture");
    assert.equal(produced.story.scenes[0]!.startsFromPicture, true);

    // Unticking it makes the quote an ordinary video again; nothing is charged either way.
    const words = await produceScene(t.p, created.id, scene.id, { fromPicture: false });
    assert.equal(words.quoteMessageId, produced.quoteMessageId);
    assert.equal(words.story.scenes[0]!.startsFromPicture, false);
    await produceScene(t.p, created.id, scene.id);
    const clip = await generate(t, produced.quoteMessageId);
    assert.equal(clip.status, "READY", clip.error ?? "");
    assert.equal(clip.parentAssetId, asset.id);
  });

  it("creates a brand image and keeps it with the brand's pictures", async () => {
    const t = await tenant();
    const b = await brand(t);
    const input = aiPictureSchema.parse({ prompt: "A weekend offer poster with steaming chai", aspectRatio: "1:1" });
    const quote = await aiPictures(t.p, "brand", b.id, input);
    assert.equal(quote.assets.length, 0, "the cost first");
    assert.ok(quote.quote.credits > 0);
    const before = await credits(t.org.id);
    const made = await aiPictures(t.p, "brand", b.id, { ...input, confirm: true });
    assert.equal(made.assets.length, 1);
    assert.equal(await credits(t.org.id), before - quote.quote.credits);
    const asset = await finish(made.assets[0]!.id);
    assert.equal(asset.status, "READY");
    assert.equal(asset.brandId, b.id, "made for the brand, with its name and colours in the brief");
    assert.deepEqual((asset.metadata as { attachTo?: unknown }).attachTo, { kind: "brand", id: b.id });
    const kept = await db.brandAttachment.findMany({ where: { brandId: b.id } });
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.kind, "IMAGE");
    assert.equal(kept[0]!.label, "Made with AI");
    // A second delivery of the worker step adds nothing.
    const { attachGeneratedPicture } = await import("@/server/picture-attach");
    assert.equal(await attachGeneratedPicture(asset.id), null);

    const other = await tenant();
    const foreign = await rejection(() => aiPictures(other.p, "brand", b.id, input));
    assert.ok(foreign instanceof ApiError && foreign.status === 404, "another team's brand is not found");
  });
});
