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

  it("refuses the modes BytePlus does not offer", () => {
    assert.throws(() => bytePlusVideoBody(cfg, { prompt: "x", video_url: "u" }, "extend"), /not available on BytePlus/);
    assert.throws(() => bytePlusVideoBody(cfg, { prompt: "x", video_urls: ["u"] }, "reference"), /not available on BytePlus/);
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
