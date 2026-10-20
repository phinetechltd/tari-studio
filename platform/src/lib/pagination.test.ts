import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { paged, pageHref, pageRequest, pageWindow } from "./pagination";

describe("pagination", () => {
  it("reads ?page= safely: anything odd is page 1, and huge pages are capped", () => {
    assert.deepEqual(pageRequest("3", 25), { page: 3, pageSize: 25, skip: 50, take: 25 });
    for (const bad of [undefined, null, "", "0", "-2", "abc", "1.9e999"]) assert.equal(pageRequest(bad as string).page, 1, String(bad));
    assert.equal(pageRequest("2.7").page, 2);
    assert.equal(pageRequest(["4", "9"]).page, 4);
    assert.equal(pageRequest("999999999").page, 10_000);
  });

  it("counts pages, with at least one", () => {
    assert.equal(paged([], 0, pageRequest(1)).pages, 1);
    assert.equal(paged([], 116, pageRequest(1, 25)).pages, 5);
    assert.equal(paged([], 125, pageRequest(1, 25)).pages, 5);
  });

  it("shows nearby page numbers with gaps", () => {
    assert.deepEqual(pageWindow(1, 5), [1, 2, 3, 4, 5]);
    assert.deepEqual(pageWindow(6, 12), [1, "gap", 5, 6, 7, "gap", 12]);
    assert.deepEqual(pageWindow(1, 12), [1, 2, "gap", 12]);
    assert.deepEqual(pageWindow(12, 12), [1, "gap", 11, 12]);
  });

  it("keeps filters in page links, and drops the page number for page 1", () => {
    assert.equal(pageHref("/platform/blog", { status: "DRAFT", q: "ai", page: "3" }, 2), "/platform/blog?status=DRAFT&q=ai&page=2");
    assert.equal(pageHref("/platform/blog", { status: "DRAFT", q: undefined }, 1), "/platform/blog?status=DRAFT");
    assert.equal(pageHref("/platform/templates", { page: "2" }, 3, "sharedPage"), "/platform/templates?page=2&sharedPage=3");
  });
});
