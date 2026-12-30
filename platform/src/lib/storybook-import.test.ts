import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { boxOnPage, castFacesInput, castFacesSystem, fromSeedGrid, hasTextLayer, importAnswerFromSeedGrid, importBook, importInput, importSettings, importSystem, parseCastFaces, parseImportAnswer, textOnlyAnswer, viewSize, VIEW_MAX, type PageForModel } from "./storybook-import";

const answer = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    title: "The Curse",
    logline: "Five teenagers follow a hologram into a buried city.",
    premise: "",
    genres: ["cinematic-drama"],
    pictureStyle: "comic",
    characters: [{ name: "Amara", role: "Leader", portrait: { page: 3, box: [10, 20, 110, 140] } }],
    scenes: [{ title: "The Lab", visual: "", summary: "They see the city.", picture: { page: 2, picture: 1 } }],
    ...over,
  });

describe("storybook import", () => {
  it("keeps page views within what the model reads unresized", () => {
    for (const [w, h] of [[595, 842], [842, 595], [1625, 2300], [400, 3000], [3000, 3000]] as const) {
      const v = viewSize(w, h);
      assert.ok(v.width <= VIEW_MAX.width && v.height <= VIEW_MAX.height, `${w}x${h}`);
      assert.ok(Math.ceil(v.width / 28) * Math.ceil(v.height / 28) <= VIEW_MAX.tokens, `${w}x${h} tokens`);
      assert.ok(Math.abs(v.width / v.height - w / h) < 0.02, "aspect kept");
    }
  });

  it("maps a box from the view to the full page, in order, clamped and grown", () => {
    const view = { width: 700, height: 1000 };
    const page = { width: 1400, height: 2000 };
    assert.deepEqual(boxOnPage([100, 100, 300, 400], view, page), { left: 200, top: 200, width: 400, height: 600 });
    assert.deepEqual(boxOnPage([300, 400, 100, 100], view, page), { left: 200, top: 200, width: 400, height: 600 }, "corners put in order");
    assert.deepEqual(boxOnPage([-50, 900, 800, 1200], view, page), { left: 0, top: 1800, width: 1400, height: 200 }, "clamped to the page");
    const grown = boxOnPage([100, 100, 300, 300], view, page, 0.1)!;
    assert.equal(grown.left, 160);
    assert.equal(grown.width, 480);
    assert.equal(boxOnPage([10, 10, 20, 20], view, page), null, "too small to be a picture");
    assert.equal(boxOnPage(undefined, view, page), null);
  });

  it("reads the model's answer, dropping what it got wrong instead of failing", () => {
    const a = parseImportAnswer(`Sure:\n${answer({ genres: ["cinematic-drama", "made-up"], pictureStyle: "watercolour", tagline: 42 })}`)!;
    assert.ok(a);
    assert.equal(a.pictureStyle, "film", "an unknown style falls back to film");
    assert.equal(a.tagline, "");
    assert.deepEqual(importSettings(a).genres, ["cinematic-drama"]);
    assert.equal(a.characters[0]!.portrait?.page, 3);
    assert.equal(parseImportAnswer("no json here"), null);
    assert.equal(parseImportAnswer(answer({ scenes: [] })), null, "a book with no scenes is not an answer");
  });

  it("turns the answer into a storybook every part of Story Studio reads", () => {
    const book = importBook(parseImportAnswer(answer())!);
    assert.equal(book.premise, "Five teenagers follow a hologram into a buried city.", "the logline stands in for a missing premise");
    assert.equal(book.scenes[0]!.visual, "They see the city.", "a missing visual falls back to the summary");
    assert.equal(book.characters[0]!.name, "Amara");
  });

  it("picks a format that fits the number of scenes", () => {
    const scenes = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `S${i}`, visual: "x" }));
    assert.equal(importSettings(parseImportAnswer(answer({ scenes: scenes(4) }))!).format, "short");
    assert.equal(importSettings(parseImportAnswer(answer({ scenes: scenes(10) }))!).format, "short-film");
    assert.equal(importSettings(parseImportAnswer(answer({ scenes: scenes(16) }))!).format, "episode");
  });

  it("tells the model which attached view is which page", () => {
    const text = importInput("book.pdf", [
      { page: 1, lines: [{ top: 0.1, text: "Title" }], pictures: [[1, 2, 3, 4]], view: { width: 700, height: 1000 } },
      { page: 2, lines: [], pictures: [], view: null },
      { page: 3, lines: [], pictures: [], view: { width: 700, height: 1000 } },
    ]);
    assert.match(text, /PAGE 1 \(attached view 1, 700 x 1000 pixels\)/);
    assert.match(text, /PAGE 2 \(text only, no view\)/);
    assert.match(text, /PAGE 3 \(attached view 2/);
    assert.match(text, /10% down: Title/);
  });

  it("reads a storyboard from its text layer, never a comic", () => {
    const page = (n: number, text: string[]): PageForModel => ({ page: n, lines: text.map((t, i) => ({ top: i / 10, text: t })), pictures: [[0, 100, 700, 500]], view: { width: 723, height: 1024 } });
    const board = Array.from({ length: 10 }, (_, i) => page(i + 1, [`SCENE ${i + 1} — THE LAB`, "Amara stands at the bench while the map glows and the others gather round her."]));
    assert.equal(hasTextLayer(board), true);
    const comic = Array.from({ length: 15 }, (_, i) => page(i + 1, i === 6 ? ["Chapter two"] : []));
    assert.equal(hasTextLayer(comic), false);
    assert.equal(hasTextLayer([]), false);
  });

  it("keeps only numbered pictures and no portraits from a text-only read", () => {
    const a = parseImportAnswer(answer({ scenes: [{ title: "A", picture: { page: 2, picture: 1 } }, { title: "B", picture: { page: 3, box: [1, 2, 300, 400] } }] }))!;
    const t = textOnlyAnswer(a);
    assert.deepEqual(t.scenes[0]!.picture, { page: 2, picture: 1 });
    assert.equal(t.scenes[1]!.picture, null, "a box is a guess at a picture the model never saw");
    assert.equal(t.characters[0]!.portrait, null);
  });

  it("tells a text-only reader where the pictures sit, not to give boxes", () => {
    const pages: PageForModel[] = [{ page: 1, lines: [{ top: 0.05, text: "SCENE 1 — THE LAB" }], pictures: [[0, 102, 700, 512]], view: { width: 723, height: 1024 } }];
    const input = importInput("Book.pdf", pages, { textOnly: true });
    assert.match(input, /PAGE 1\nPictures on it: 1: from 10% to 50% down/);
    assert.doesNotMatch(input, /attached view/);
    assert.match(importSystem({ textOnly: true }), /Never give a box/);
    assert.match(importSystem(), /attached in page order/);
  });

  it("asks for the cast's faces in the book's pictures and keeps only sure answers for known characters", () => {
    const input = castFacesInput(
      [{ n: 1, view: { width: 768, height: 432 }, scene: "scene 1: The Hologram", people: ["Amara", "Ekaru"] }],
      [{ name: "Amara", look: "17, braids", outfit: "a crimson Ankara dress" }],
    );
    assert.match(input, /Picture 1 \(768x432\), scene 1: The Hologram; the scene names Amara, Ekaru/);
    assert.match(input, /- Amara: 17, braids; wears a crimson Ankara dress/);
    assert.match(castFacesSystem(), /clothes each one wears/);
    assert.match(castFacesSystem(), /Leave out only someone you cannot tell apart/);

    const raw = `Here: {"faces":[{"name":"amara","picture":1,"box":[10,20,200,240]},{"name":"Amara","picture":1,"box":[0,0,9,9]},{"name":"Stranger","picture":1,"box":[1,2,3,4]},{"name":"Ekaru","picture":4,"box":[1,2,3,4]},{"name":"Ekaru","picture":"1","box":["5","6","70","80"]}]}`;
    assert.deepEqual(parseCastFaces(raw, ["Amara", "Ekaru"], 2), [
      { name: "Amara", picture: 1, box: [10, 20, 200, 240] },
      { name: "Ekaru", picture: 1, box: [5, 6, 70, 80] },
    ]);
    assert.deepEqual(parseCastFaces("no json here", ["Amara"], 1), []);
    assert.deepEqual(parseCastFaces('{"faces":"none"}', ["Amara"], 1), []);
  });

  it("moves Seed's 0-1000 grid boxes to pixels of each picture as sent", () => {
    assert.deepEqual(fromSeedGrid([0, 0, 1000, 1000], { width: 768, height: 432 }), [0, 0, 768, 432]);
    assert.deepEqual(fromSeedGrid([262, 652, 382, 873], { width: 768, height: 432 }), [201, 282, 293, 377]);
    const answer = parseImportAnswer(
      JSON.stringify({
        title: "T",
        characters: [{ name: "Amara", portrait: { page: 2, box: [500, 500, 1000, 1000] } }, { name: "Ekaru", portrait: { page: 1, picture: 1 } }],
        scenes: [{ title: "S", picture: { page: 1, box: [0, 0, 500, 500] } }, { title: "S2", picture: { page: 3, box: [1, 2, 3, 4] } }],
      }),
    )!;
    const moved = importAnswerFromSeedGrid(answer, [{ width: 800, height: 600 }, { width: 400, height: 1000 }]);
    assert.deepEqual(moved.characters[0]!.portrait, { page: 2, box: [200, 500, 400, 1000] });
    assert.deepEqual(moved.characters[1]!.portrait, { page: 1, picture: 1 }, "a numbered picture has no box to move");
    assert.deepEqual(moved.scenes[0]!.picture, { page: 1, box: [0, 0, 400, 300] });
    assert.deepEqual(moved.scenes[1]!.picture, { page: 3, box: [1, 2, 3, 4] }, "a page without a view keeps its box");
  });
});
