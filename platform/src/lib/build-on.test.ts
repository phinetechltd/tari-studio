import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BUILD_ON, BUILD_ON_ACTIONS, baseWords, buildOnActions, buildOnPrompt, isBuildOnAction, modeRefusal } from "./build-on";
import { MODES } from "./generation-models";

describe("build on a finished result", () => {
  it("offers animate, change and variations on a picture, and longer or change on a clip", () => {
    assert.deepEqual(buildOnActions("IMAGE"), ["animate", "change-image", "variation"]);
    assert.deepEqual(buildOnActions("VIDEO"), ["extend", "change-video"]);
    assert.deepEqual(buildOnActions("AUDIO"), []);
  });

  it("starts each action from the right kind of result and makes the right kind of generation", () => {
    for (const action of BUILD_ON_ACTIONS) {
      const spec = BUILD_ON[action];
      assert.ok(buildOnActions(spec.from).includes(action), action);
      // A source mode must start from what the action starts from.
      const source = MODES[spec.mode].source;
      if (source) assert.equal(source, spec.from, action);
    }
    assert.equal(BUILD_ON.animate.mode, "animate");
    assert.equal(BUILD_ON["change-image"].mode, "image-edit");
    assert.equal(BUILD_ON.variation.mode, "image-edit");
    assert.equal(BUILD_ON.extend.mode, "extend");
    assert.equal(BUILD_ON["change-video"].mode, "edit");
    assert.ok(BUILD_ON["change-image"].asksForChange && BUILD_ON["change-video"].asksForChange);
    assert.ok(!BUILD_ON.animate.asksForChange);
  });

  it("prefills the earlier words, without stacking leads or earlier changes", () => {
    assert.equal(buildOnPrompt("animate", "a tea stall at dawn"), "Bring this image to life: a tea stall at dawn");
    const twice = buildOnPrompt("extend", buildOnPrompt("animate", "a tea stall at dawn"));
    assert.equal(twice, "Continue the scene: a tea stall at dawn");
    assert.equal(baseWords("a tea stall. Changes requested: warmer light."), "a tea stall.");
    assert.ok(buildOnPrompt("variation", "x".repeat(3000)).length <= 2000);
  });

  it("knows its action names", () => {
    assert.ok(isBuildOnAction("variation"));
    assert.ok(!isBuildOnAction("upscale"));
  });

  it("says plainly when the generation service cannot extend or edit a clip", () => {
    // A Seedance 2 model on BytePlus takes clips, so nothing is refused.
    assert.equal(modeRefusal("byteplus", "extend", { videoModel: "dreamina-seedance-2-5-260128" }), null);
    assert.equal(modeRefusal("byteplus", "edit", { videoModel: "dreamina-seedance-2-5-260128" }), null);
    assert.match(modeRefusal("byteplus", "extend", { videoModel: "seedance-1-0-pro-250528" }) ?? "", /not available right now/);
    assert.match(modeRefusal("byteplus", "extend") ?? "", /not available right now/);
    assert.match(modeRefusal("byteplus", "edit") ?? "", /not available right now/);
    assert.equal(modeRefusal("byteplus", "animate"), null);
    assert.equal(modeRefusal("byteplus", "image-edit"), null);
    assert.equal(modeRefusal("higgsfield", "extend"), null);
    assert.equal(modeRefusal("simulator", "edit"), null);
    // No admin words in what a person reads.
    for (const m of ["extend", "edit"] as const) assert.doesNotMatch(modeRefusal("byteplus", m)!, /byteplus|higgsfield|admin|provider/i);
  });
});
