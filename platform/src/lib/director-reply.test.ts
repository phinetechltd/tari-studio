import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { jsonObject, parseDirectorReply, parseScriptReply, salvagePrompt, stripThinking } from "./prompt-recipes";
import { interpret } from "./studio-intent";

describe("the director's reply, as reasoning models write it", () => {
  it("drops thinking, closed or left open, and fences", () => {
    assert.equal(stripThinking("<think>I should write JSON.</think>\n```json\n{\"a\":1}\n```"), '{"a":1}');
    assert.equal(stripThinking("Let me think about {braces} first...</think>{\"a\":1}"), '{"a":1}');
  });

  it("finds the object with the wanted key among drafts and prose, respecting braces in strings", () => {
    const text = 'Draft: {"notes": "x"} ... here is the answer: {"prompt": "A shop at dawn, sign reads \\"Karibu {open}\\".", "story": "hadithi"} Done.';
    const o = jsonObject(text, "prompt") as { prompt: string; story: string };
    assert.equal(o.story, "hadithi");
    assert.match(o.prompt, /Karibu \{open\}/);
    assert.equal(jsonObject("no json here"), null);
    assert.deepEqual(jsonObject("x {\"only\": 1} y"), { only: 1 });
  });

  it("reads a reply wrapped in thinking, and a plain-text prompt when the format was ignored", () => {
    const wrapped = '<think>The brand is warm.</think>{"prompt": "Wanjiru pours chai at dawn in her Kawangware kiosk, steam rising.", "story": "intimate", "sessionNotes": "dawn kiosk"}';
    const r = parseDirectorReply(wrapped, 2000);
    assert.equal(r?.story, "intimate");
    assert.match(r!.prompt, /^Wanjiru pours/);

    const plain = parseDirectorReply("<think>ok</think>A slow push-in on Otieno's boda at a Nairobi stage as the morning light hits the matatus, warm gold accents, 9:16.", 2000);
    assert.match(plain!.prompt, /^A slow push-in/);
    assert.equal(plain?.story, null);

    assert.equal(parseDirectorReply("<think>still thinking", 2000), null);
    assert.equal(parseDirectorReply("Sure!", 2000), null);
  });

  it("finds a script inside thinking and prose", () => {
    const s = parseScriptReply('<think>plan</think>Here: {"script": {"title": "T", "scenes": [{"start": 0, "end": 5, "visual": "A kiosk"}]}}', 5);
    assert.equal(s?.scenes.length, 1);
  });

  it("does not read the word story as a vertical format", () => {
    assert.equal(interpret("/image a poster that tells the story of a salon owner, square").meta.aspectRatio, "1:1");
    assert.equal(interpret("/image the story of a salon owner").meta.aspectRatio, "1:1");
    assert.equal(interpret("/video an instagram story for the salon").meta.aspectRatio, "9:16");
    assert.equal(interpret("/video a vertical clip").meta.aspectRatio, "9:16");
    assert.equal(interpret("/video a wide shot of the shop, square").meta.aspectRatio, "1:1");
  });
});

describe("a reply cut off mid-answer", () => {
  it("salvages the prompt from unfinished JSON and drops the broken last sentence", () => {
    const cut = '{"prompt": "Baraka, a calm landlord, stands on a balcony at dusk as the lights switch on floor by floor. His phone shows every unit\\"s balance. The scene captures the moment the building powers up just before the';
    assert.equal(salvagePrompt(cut), 'Baraka, a calm landlord, stands on a balcony at dusk as the lights switch on floor by floor. His phone shows every unit"s balance.');
    const r = parseDirectorReply(cut, 2000);
    assert.match(r!.prompt, /^Baraka, a calm landlord/);
    assert.equal(r?.story, null);
    assert.equal(salvagePrompt('{"story": "epic", "prompt": "Too short'), null);
    assert.equal(salvagePrompt("no json"), null);
  });
});

describe("a plain answer that is not a prompt", () => {
  it("is refused, so the composed prompt is sent instead of a refusal or a stand-in", () => {
    for (const reply of [
      "[fixtures] A short answer from the stand-in provider, long enough to pass a length check.",
      "I'm sorry, but I can't help with creating that particular advertisement for you today.",
      "Sure! Here is a production-ready prompt for your Nairobi juice bar advert, as requested.",
      "Unfortunately the brand notes conflict with the idea, so I cannot write this prompt.",
      "The answer must be JSON, so here it is without the JSON wrapper as you can see clearly.",
    ]) {
      assert.equal(parseDirectorReply(reply, 2000), null, reply);
    }
    assert.match(parseDirectorReply("A slow push-in on a boda rider at a Nairobi stage at sunrise, warm gold light, 9:16.", 2000)!.prompt, /^A slow push-in/);
  });
});

