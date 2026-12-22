import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import sharp from "sharp";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { MODULE_KEYS } from "@/lib/modules";
import { directorSystem, type VideoScript } from "@/lib/prompt-recipes";
import type { Principal } from "@/lib/rbac";
import { modelLabelFor, modelsForMode } from "@/server/ai-models";
import { aiPictures, aiPictureSchema, aiPictureStatus } from "@/server/ai-pictures";
import { addCharacterImages, createCharacter } from "@/server/characters";
import { grantCredits, wallet } from "@/server/credits";
import { assetView, pollGeneration, submitGeneration } from "@/server/generation";
import { QUALITY_CLAUSE } from "@/server/prompt-context";
import { directorBrief, promptMetaOf } from "@/server/prompt-director";
import { bytesForProvider } from "@/server/storage";
import { saveAttachment } from "@/server/studio-attachments";
import { createThread, generateFromQuote, postMessage, quoteFromScript, updateQuote, writeScriptForMessage, type ScriptMeta } from "@/server/studio";
import { createOrgTemplate, orgTemplateSchema } from "@/server/templates";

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

const file = (bytes: Uint8Array | string, name: string, type: string) => new File([bytes as BlobPart], name, { type });
const solid = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();

/** A minimal MP4: an ftyp box, then moov > mvhd (version 0) with a timescale and duration. */
function mp4(timescale: number, duration: number): Uint8Array {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    return out;
  };
  const mvhd = new Uint8Array(100);
  const v = new DataView(mvhd.buffer);
  v.setUint32(12, timescale);
  v.setUint32(16, duration);
  const ftyp = box("ftyp", new Uint8Array(8));
  const moov = box("moov", box("mvhd", mvhd));
  const all = new Uint8Array(ftyp.length + moov.length);
  all.set(ftyp);
  all.set(moov, ftyp.length);
  return all;
}

/** A PCM WAV header with `bytes` of silence at `byteRate`. */
function wav(byteRate: number, bytes: number): Uint8Array {
  const out = new Uint8Array(44 + bytes);
  const v = new DataView(out.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint32(28, byteRate, true);
  put(36, "data");
  v.setUint32(40, bytes, true);
  return out;
}

/** Runs the worker's two steps on an asset and returns it. */
async function finish(assetId: string) {
  await submitGeneration(assetId, false);
  await pollGeneration(assetId, 0);
  return db.generatedAsset.findUniqueOrThrow({ where: { id: assetId } });
}

async function generate(t: Tenant, quoteId: string) {
  const done = await generateFromQuote(t.org.id, t.user.id, quoteId);
  return db.generatedAsset.findUniqueOrThrow({ where: { id: done.asset!.id } });
}

describe("Studio attachments, scripts, African models and AI pictures", () => {
  let dir: string;
  let PNG: Buffer;
  let PNG2: Buffer;
  before(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "tari-files-"));
    process.env.STORAGE_DIR = path.relative(process.cwd(), dir);
    process.env.SIMULATOR_GEN_MS = "0";
    resetEnvCache();
    PNG = await solid(400, 400, "#c8321e");
    PNG2 = await solid(480, 360, "#1e64c8");
  });
  after(async () => {
    await db.$disconnect();
    await rm(dir, { recursive: true, force: true });
  });

  it("makes a picture from attached pictures, sends them to the model, and re-routes when Video is picked", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const pic = await saveAttachment(t.org.id, thread.id, t.user.id, file(PNG, "shop.png", "image/png"));
    assert.equal(pic.kind, "IMAGE");

    const [said, quote] = await postMessage(t.org.id, thread.id, "/image the same shop at night with warm neon lights", { attachmentIds: [pic.id] });
    assert.equal((said!.meta as unknown as { attachments: Array<{ id: string }> }).attachments[0]!.id, pic.id, "the chat shows what was attached");
    assert.equal(quote!.meta!.mode, "image-edit");
    assert.equal(quote!.meta!.modelKey, "qwen-image-3", "the default for pictures made from pictures");
    assert.match(quote!.meta!.routeNote ?? "", /Made from your 1 picture/);

    const asset = await generate(t, quote!.id);
    assert.equal(asset.model, "alibaba/qwen-image-3/edit");
    const done = await finish(asset.id);
    assert.equal(done.status, "READY", done.error ?? "");
    assert.equal(promptMetaOf(done).attachments?.length, 1);
    // The picture went to the provider (the upload cache keeps its link by content).
    const sent = await bytesForProvider(promptMetaOf(done).attachments![0]!.key);
    const sha256 = crypto.createHash("sha256").update(sent.bytes).digest("hex");
    assert.ok(await db.providerFile.findUnique({ where: { provider_sha256: { provider: "SIMULATOR", sha256 } } }));
    assert.deepEqual((await directorBrief(done)).attachments, { images: 1, videos: 0, audios: 0 });

    // The same picture with Video picked: it guides the video (a reference), it does not open it.
    const [, again] = await postMessage(t.org.id, thread.id, "/image a poster of the shop", { attachmentIds: [pic.id] });
    const moved = await updateQuote(t.org.id, again!.id, { mode: "video" });
    assert.equal(moved.meta!.mode, "reference");
    assert.match(moved.meta!.routeNote ?? "", /used in the scene you describe/);
    assert.equal(moved.meta!.startImage, null, "attached files take the place of a starting picture");
  });

  it("edits an attached clip at its own length, and makes a reference video from pictures and audio", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const clip = await saveAttachment(t.org.id, thread.id, t.user.id, file(mp4(1000, 6000), "street.mp4", "video/mp4"));
    const jingle = await saveAttachment(t.org.id, thread.id, t.user.id, file(wav(16000, 48000), "jingle.wav", "audio/wav"));
    assert.equal(clip.durationSeconds, 6);
    assert.equal(jingle.durationSeconds, 3);

    const [, edit] = await postMessage(t.org.id, thread.id, "make the sky a golden sunset", { attachmentIds: [clip.id, jingle.id] });
    assert.equal(edit!.meta!.mode, "edit");
    assert.equal(edit!.meta!.seconds, 6, "an edit is as long as its clip");
    assert.match(edit!.meta!.routeNote ?? "", /guided by 1 more file/);
    const length = await rejection(() => updateQuote(t.org.id, edit!.id, { seconds: 10 }));
    assert.equal((length as ApiError).status, 422);

    const edited = await generate(t, edit!.id);
    assert.equal(edited.model, "bytedance/seedance-2.5/video-edit");
    const editDone = await finish(edited.id);
    assert.equal(editDone.status, "READY", editDone.error ?? "");
    assert.deepEqual((await directorBrief(editDone)).attachments, { images: 0, videos: 1, audios: 1 });

    const a = await saveAttachment(t.org.id, thread.id, t.user.id, file(PNG, "a.png", "image/png"));
    const b = await saveAttachment(t.org.id, thread.id, t.user.id, file(PNG2, "b.png", "image/png"));
    const [, ref] = await postMessage(t.org.id, thread.id, "/video a busy market day ad, 8 seconds", { attachmentIds: [a.id, b.id, jingle.id] });
    assert.equal(ref!.meta!.mode, "reference");
    assert.match(ref!.meta!.routeNote ?? "", /2 pictures and 1 audio file/);
    const refAsset = await generate(t, ref!.id);
    assert.match(refAsset.model, /reference-to-video$/);
    assert.equal((await finish(refAsset.id)).status, "READY");
  });

  it("refuses files that are not what they say, too long, or from another project; ignores files a picture cannot use", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const fake = await rejection(() => saveAttachment(t.org.id, thread.id, t.user.id, file("<svg onload=alert(1)>", "evil.png", "image/png")));
    assert.equal((fake as ApiError).status, 422);
    const long = await rejection(() => saveAttachment(t.org.id, thread.id, t.user.id, file(mp4(1000, 31_000), "long.mp4", "video/mp4")));
    assert.match((long as ApiError).message, /at most 30 seconds/);
    const mov = await rejection(() => saveAttachment(t.org.id, thread.id, t.user.id, file("x", "clip.mov", "video/quicktime")));
    assert.equal((mov as ApiError).status, 422);

    const c1 = await saveAttachment(t.org.id, thread.id, t.user.id, file(mp4(1000, 20_000), "c1.mp4", "video/mp4"));
    const c2 = await saveAttachment(t.org.id, thread.id, t.user.id, file(mp4(1000, 20_001), "c2.mp4", "video/mp4"));
    const total = await rejection(() => postMessage(t.org.id, thread.id, "join these", { attachmentIds: [c1.id, c2.id] }));
    assert.match((total as ApiError).message, /30 seconds/);

    const other = await createThread(t.org.id, t.user.id);
    const elsewhere = await rejection(() => postMessage(t.org.id, other.id, "/image use this", { attachmentIds: [c1.id] }));
    assert.equal((elsewhere as ApiError).status, 422, "a file stays with the project it was added to");
    const stranger = await tenant();
    const strangerThread = await createThread(stranger.org.id, stranger.user.id);
    const theft = await rejection(() => postMessage(stranger.org.id, strangerThread.id, "/image use this", { attachmentIds: [c1.id] }));
    assert.equal((theft as ApiError).status, 422);

    const tune = await saveAttachment(t.org.id, thread.id, t.user.id, file(wav(16000, 32000), "tune.wav", "audio/wav"));
    const [, still] = await postMessage(t.org.id, thread.id, "/image a calm poster", { attachmentIds: [tune.id] });
    assert.equal(still!.meta!.mode, "image");
    assert.match(still!.meta!.routeNote ?? "", /not used/);
  });

  it("writes a script, then makes a video that follows it, keeping an edited on-screen word", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const [, pending] = await postMessage(t.org.id, thread.id, "/script a 30 second ad for Tari Electra: a landlord struggles with one shared meter, then sub-meters bring peace");
    assert.equal(pending!.kind, "SCRIPT");
    assert.equal((pending!.meta as unknown as ScriptMeta).pending, true, "the worker writes it; the request never waits on the model");
    assert.equal(await db.job.count({ where: { type: "studio.script", dedupeKey: `studio.script:${pending!.id}` } }), 1);
    const early = await rejection(() => quoteFromScript(t.org.id, pending!.id));
    assert.equal((early as ApiError).status, 409);

    await writeScriptForMessage(pending!.id, false);
    const s = await db.studioMessage.findUniqueOrThrow({ where: { id: pending!.id } });
    const sm = s.meta as unknown as ScriptMeta;
    assert.equal(sm.pending, undefined);
    assert.equal(sm.seconds, 30);
    const written = sm.script!;
    assert.equal(Math.max(...written.scenes.map((x) => x.end)), 30);
    assert.match(s.body, /Scene 1 \| 0–15 s/);
    assert.equal(await db.generatedAsset.count({ where: { organizationId: t.org.id } }), 0, "a script makes and charges nothing");

    // A script the model cannot write says so in the chat instead of waiting forever.
    const [, failing] = await postMessage(t.org.id, thread.id, "/script an ad [director-fail]");
    await writeScriptForMessage(failing!.id, false);
    const failed = await db.studioMessage.findUniqueOrThrow({ where: { id: failing!.id } });
    assert.equal(failed.kind, "TEXT");
    assert.match(failed.body, /could not be used/);

    const fixed: VideoScript = { ...written, scenes: written.scenes.map((x, i) => (i === 1 ? { ...x, onScreenText: ["KES 4,750 a PC"] } : x)) };
    const quote = await quoteFromScript(t.org.id, s.id, fixed);
    assert.equal(quote.kind, "QUOTE");
    assert.equal(quote.meta!.mode, "video");
    assert.equal(quote.meta!.seconds, 30);
    assert.deepEqual(quote.meta!.script?.scenes[1]?.onScreenText, ["KES 4,750 a PC"]);
    assert.match((await db.studioMessage.findUniqueOrThrow({ where: { id: s.id } })).body, /KES 4,750 a PC/, "the script card keeps the edit");
    const bad = await rejection(() => quoteFromScript(t.org.id, s.id, { scenes: [] }));
    assert.equal((bad as ApiError).status, 422);

    // Kiswahili and English, picked on the quote, reaches the director.
    await updateQuote(t.org.id, quote.id, { choices: { language: "sw-en" } });
    const asset = await generate(t, quote.id);
    assert.match(asset.prompt, /On-screen text, in very large plain capitals, held still: "KES 4,750 a PC"/, "the composed prompt follows the script");
    assert.match(asset.prompt, /Kiswahili and English/);
    const brief = await directorBrief(asset);
    assert.deepEqual(brief.script?.scenes[1]?.onScreenText, ["KES 4,750 a PC"]);
    assert.match(directorSystem(brief), /approved the script/);
    assert.match(directorSystem(brief), /everyday Kenyan mix of Kiswahili and English/);
    const done = await finish(asset.id);
    assert.equal(done.status, "READY", done.error ?? "");
    assert.deepEqual(promptMetaOf(done).script?.scenes[1]?.onScreenText, ["KES 4,750 a PC"], "the approved script is never replaced");
    assert.equal(assetView(done).script?.scenes.length, written.scenes.length);
  });

  it("has the director write the script of an unscripted video and keeps it with the result", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const [, quote] = await postMessage(t.org.id, thread.id, "/video a boda rider delivers a meter to a landlord, 10 seconds");
    const asset = await generate(t, quote!.id);
    assert.ok(asset.prompt.endsWith(QUALITY_CLAUSE), "hands and words are asked for even without the director");
    const done = await finish(asset.id);
    assert.equal(promptMetaOf(done).promptSource, "director");
    const script = assetView(done).script;
    assert.ok(script && script.scenes.length >= 1);
    assert.equal(Math.max(...script.scenes.map((x) => x.end)), 10);
  });

  it("runs AK1 and AK2 on Wan 3.0, each with its own African blend, and names neither engine to customers", async () => {
    const t = await tenant();
    const thread = await createThread(t.org.id, t.user.id);
    const [, q1] = await postMessage(t.org.id, thread.id, "/video a mama mboga greets customers at dawn, 6 seconds");
    const ak1 = await updateQuote(t.org.id, q1!.id, { modelKey: "ak1" });
    assert.match(ak1.body, /AK1 \(African Kontent 1\)/);
    const a1 = await generate(t, q1!.id);
    assert.equal(a1.model, "alibaba/wan-3.0/text-to-video");
    const s1 = directorSystem(await directorBrief(a1));
    assert.match(s1, /AK1 \(African Kontent 1\)/);
    assert.match(s1, /grounded documentary realism/);
    assert.equal((await finish(a1.id)).status, "READY");

    const [, q2] = await postMessage(t.org.id, thread.id, "/video the same stall as a bold commercial, 6 seconds");
    await updateQuote(t.org.id, q2!.id, { modelKey: "ak2" });
    const a2 = await generate(t, q2!.id);
    assert.equal(a2.model, "alibaba/wan-3.0/text-to-video");
    const s2 = directorSystem(await directorBrief(a2));
    assert.match(s2, /Afro-cinematic/);
    assert.doesNotMatch(s2, /grounded documentary realism/);

    // The library names the model, not the engine; Wan neither changes nor extends clips.
    assert.equal(await modelLabelFor(a2.modelKey, a2.model), "AK2 (African Kontent 2)");
    assert.equal(await modelLabelFor(a1.modelKey, a1.model), "AK1 (African Kontent 1)");
    assert.ok(!(await modelsForMode("extend")).some((m) => m.key === "ak2"), "an AK2 clip is extended by the default editing model");
  });

  it("shows a character's AI picture cost first, charges only on Accept, and adds the finished picture", async () => {
    const t = await tenant();
    const c = await createCharacter(t.p, { name: "Mama Wanjiru", description: "A warm woman in her fifties with round glasses and a yellow headwrap", brandId: null });
    await addCharacterImages(t.p, c.id, [file(PNG, "face.png", "image/png")]);
    const before = (await wallet(t.org.id)).credits;

    const asked = await aiPictures(t.p, "character", c.id, aiPictureSchema.parse({ prompt: "smiling at her market stall", count: 2 }));
    assert.equal(asked.assets.length, 0, "a quote makes nothing");
    assert.equal(asked.quote.mode, "image-edit", "her current picture keeps her look");
    assert.equal(asked.quote.references, 1);
    assert.equal(asked.quote.count, 1, "a free plan makes one at a time");
    assert.match(asked.quote.notes.join(" "), /at a time/);
    assert.equal((await wallet(t.org.id)).credits, before, "nothing charged for a quote");

    const made = await aiPictures(t.p, "character", c.id, aiPictureSchema.parse({ prompt: "smiling at her market stall", confirm: true }));
    assert.equal(made.assets.length, 1);
    assert.equal((await wallet(t.org.id)).credits, before - made.quote.credits);
    const asset = await db.generatedAsset.findUniqueOrThrow({ where: { id: made.assets[0]!.id } });
    assert.deepEqual(promptMetaOf(asset).attachTo, { kind: "character", id: c.id });
    assert.equal(promptMetaOf(asset).purpose, "character");
    assert.match(directorSystem(await directorBrief(asset)), /character's reference picture/);
    const done = await finish(asset.id);
    assert.equal(done.status, "READY", done.error ?? "");
    const images = await db.characterImage.findMany({ where: { characterId: c.id }, orderBy: { sortOrder: "asc" } });
    assert.equal(images.length, 2);
    assert.equal(images[1]!.assetId, asset.id);
    assert.equal((await aiPictureStatus(t.p, "character", c.id))[0]?.status, "READY");

    const stranger = await tenant();
    const refused = await rejection(() => aiPictures(stranger.p, "character", c.id, aiPictureSchema.parse({ prompt: "anything at all" })));
    assert.equal((refused as ApiError).status, 404);
    for (let i = 0; i < 4; i++) await addCharacterImages(t.p, c.id, [file(await solid(400, 400, `#0${i}0${i}0${i}`), `f${i}.png`, "image/png")]);
    const full = await rejection(() => aiPictures(t.p, "character", c.id, aiPictureSchema.parse({ prompt: "one more please" })));
    assert.equal((full as ApiError).status, 409);
  });

  it("makes an AI picture for a draft template; the director reads the template it is for", async () => {
    const t = await tenant();
    const tpl = await createOrgTemplate(
      t.p,
      orgTemplateSchema.parse({ title: "Market day promo", description: "Bright, busy market scenes with a product in the hero spot.", visibility: "PRIVATE" }),
    );
    const made = await aiPictures(t.p, "template", tpl.id, aiPictureSchema.parse({ prompt: "a fruit seller holding mangoes", confirm: true }));
    assert.equal(made.quote.mode, "image", "a template without pictures starts from words");
    const asset = await db.generatedAsset.findUniqueOrThrow({ where: { id: made.assets[0]!.id } });
    const brief = await directorBrief(asset);
    assert.equal(brief.template?.title, "Market day promo");
    assert.equal(brief.purpose, "template");
    const done = await finish(asset.id);
    assert.equal(done.status, "READY", done.error ?? "");
    const images = await db.templateImage.findMany({ where: { templateId: tpl.id } });
    assert.equal(images.length, 1);
    assert.equal(images[0]!.caption, "Made with AI");
  });
});
