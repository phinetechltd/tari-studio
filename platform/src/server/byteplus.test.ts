import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildModelInput } from "@/lib/generation-models";

import { bytePlusImageBody, bytePlusTaskState, bytePlusVideoBody, isBytePlusRequest } from "./byteplus";

const cfg = { imageModel: "seedream-x", videoModel: "seedance-x", videoAudio: false };

describe("BytePlus ModelArk adapter", () => {
  it("turns a Soul image body into a Seedream request at the right size", () => {
    const input = buildModelInput("soul", "image", { prompt: "A matatu at dusk", aspectRatio: "9:16" });
    const body = bytePlusImageBody(cfg, input);
    assert.equal(body.model, "seedream-x");
    assert.equal(body.size, "1440x2560");
    assert.equal(body.response_format, "url");
    assert.equal(body.watermark, false);
    assert.equal("image" in body, false);
  });

  it("passes reference pictures for image-edit", () => {
    const input = buildModelInput("qwen", "image-edit", { prompt: "Same bottle on a beach", aspectRatio: "1:1", imageUrls: ["data:a", "data:b"] });
    assert.deepEqual(bytePlusImageBody(cfg, input).image, ["data:a", "data:b"]);
  });

  it("turns a Seedance text-to-video body into a task with commands", () => {
    const input = buildModelInput("seedance", "video", { prompt: "A runner in Nairobi", aspectRatio: "16:9", seconds: 5 });
    const body = bytePlusVideoBody(cfg, input, "video");
    const content = body.content as Array<{ type: string; text?: string }>;
    assert.equal(body.model, "seedance-x");
    assert.match(content[0]!.text!, /^A runner in Nairobi --resolution 720p --ratio 16:9 --duration 5 --watermark false$/);
    assert.equal("generate_audio" in body, false);
  });

  it("sends the first and last frames of an animate request, without a ratio", () => {
    const input = buildModelInput("seedance", "animate", { prompt: "She smiles", aspectRatio: "9:16", seconds: 5, sourceUrl: "data:first", endImageUrl: "data:last" });
    const content = bytePlusVideoBody({ ...cfg, videoAudio: true }, input, "animate").content as Array<Record<string, unknown>>;
    assert.doesNotMatch(String(content[0]!.text), /--ratio/);
    assert.deepEqual(content.slice(1).map((c) => c.role), ["first_frame", "last_frame"]);
  });

  it("sends Seedance 2 settings as fields and the clip to change as a reference video", () => {
    const v2 = { ...cfg, videoModel: "dreamina-seedance-2-5-260628", videoAudio: true };
    const input = buildModelInput("seedance", "edit", { prompt: "Make it night time", aspectRatio: "9:16", sourceUrl: "https://app/clip.mp4", audioUrls: ["https://app/song.wav"] });
    const body = bytePlusVideoBody(v2, input, "edit");
    const content = body.content as Array<Record<string, unknown>>;
    assert.equal(content[0]!.text, "Edit @Video1: Make it night time");
    assert.deepEqual(content.slice(1).map((c) => [c.type, c.role]), [["video_url", "reference_video"], ["audio_url", "reference_audio"]]);
    assert.deepEqual([body.omni_reference_task_type, body.ratio, body.duration], ["edit", "adaptive", -1], "an edit keeps the clip's shape and length");
    assert.equal(body.generate_audio, true);
    assert.equal(body.watermark, false);
    const again = bytePlusVideoBody(v2, { ...input, prompt: "Edit @Video1: remove the man" }, "edit");
    assert.equal((again.content as Array<{ text?: string }>)[0]!.text, "Edit @Video1: remove the man", "the director's own lead is kept");
  });

  it("sends reference pictures (not a first frame) and settings for a Seedance 2 reference video", () => {
    const v2 = { ...cfg, videoModel: "dreamina-seedance-2-5-260628" };
    const input = buildModelInput("seedance", "reference", { prompt: "She and two friends dance", aspectRatio: "9:16", seconds: 10, imageUrls: ["data:her"] });
    const body = bytePlusVideoBody(v2, input, "reference");
    const roles = (body.content as Array<Record<string, unknown>>).slice(1).map((c) => c.role);
    assert.deepEqual(roles, ["reference_image"]);
    assert.deepEqual([body.ratio, body.duration, body.resolution, body.omni_reference_task_type], ["9:16", 10, "720p", "reference"]);
  });

  it("makes a video from audio alone, and keeps a first frame's shape", () => {
    const v2 = { ...cfg, videoModel: "dreamina-seedance-2-6-261215" };
    const sung = bytePlusVideoBody(v2, buildModelInput("seedance", "reference", { prompt: "A singer performs @Audio1 on a Nairobi rooftop", aspectRatio: "9:16", seconds: 15, audioUrls: ["https://app/song.wav"] }), "reference");
    assert.deepEqual((sung.content as Array<Record<string, unknown>>).slice(1).map((c) => c.role), ["reference_audio"]);
    assert.equal(sung.omni_reference_task_type, "reference");
    const opened = bytePlusVideoBody(v2, buildModelInput("seedance", "animate", { prompt: "The waves move", aspectRatio: "9:16", seconds: 5, sourceUrl: "https://app/a.png" }), "animate");
    assert.deepEqual([opened.ratio, "omni_reference_task_type" in opened], ["adaptive", false]);
    const extended = bytePlusVideoBody(v2, buildModelInput("seedance", "extend", { prompt: "the dancers keep going", aspectRatio: "9:16", seconds: 8, sourceUrl: "https://app/c.mp4" }), "extend");
    assert.deepEqual([(extended.content as Array<{ text?: string }>)[0]!.text, extended.ratio, extended.duration, extended.omni_reference_task_type], ["Extend @Video1: the dancers keep going", "adaptive", 8, "extend"]);
  });

  it("refuses clips and audio on a Seedance 1 model, with a clear way out", () => {
    assert.throws(() => bytePlusVideoBody(cfg, { prompt: "x", video_url: "u" }, "extend"), /need a Seedance 2 model/);
    assert.throws(() => bytePlusVideoBody(cfg, { prompt: "x", video_urls: ["u"] }, "reference"), /need a Seedance 2 model/);
  });

  it("reads task states, including the content filter", () => {
    assert.equal(bytePlusTaskState({ status: "running" }).status, "in_progress");
    assert.equal(bytePlusTaskState({ status: "queued" }).status, "queued");
    assert.equal(bytePlusTaskState({ status: "expired" }).status, "failed");
    const done = bytePlusTaskState({ status: "succeeded", content: { video_url: "https://v.mp4" } });
    assert.deepEqual([done.status, done.url], ["completed", "https://v.mp4"]);
    assert.equal(bytePlusTaskState({ status: "failed", error: { code: "OutputVideoSensitiveContentDetected", message: "x" } }).status, "nsfw");
  });

  it("recognises its own request ids", () => {
    assert.ok(isBytePlusRequest("bpvid:cgt-123"));
    assert.ok(isBytePlusRequest("bpimg:https://x/y.png"));
    assert.equal(isBytePlusRequest("sim_IMAGE_S_1"), false);
  });
});
