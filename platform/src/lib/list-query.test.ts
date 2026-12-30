import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanListHref, isNarrowed, listHref, listParams, MAX_SEARCH, readListQuery } from "./list-query";
import { CAMPAIGN_LIST, CHARACTER_LIST, STORY_LIST, STORY_STAGES } from "./list-specs";

describe("list sort, search and filters from the address", () => {
  it("uses the default sort, no search and no filters when the address says nothing", () => {
    const q = readListQuery(STORY_LIST, {});
    assert.deepEqual(q, { sort: "updated", q: "", filters: {}, page: undefined });
    assert.equal(isNarrowed(q), false);
  });

  it("accepts only the sorts and filter values the list offers; anything else is ignored", () => {
    const q = readListQuery(STORY_LIST, { sort: "password", stage: "deleted", show: "everything", orderBy: "id", status: "READY" });
    assert.equal(q.sort, "updated", "an unknown sort falls back to the default, never reaching the database");
    assert.deepEqual(q.filters, {}, "unknown values and params are dropped");
    const ok = readListQuery(STORY_LIST, { sort: "title", stage: "ready", show: "archived" });
    assert.equal(ok.sort, "title");
    assert.deepEqual(ok.filters, { stage: "ready", show: "archived" });
  });

  it("tidies and caps a search, and reads only the first of repeated params", () => {
    const q = readListQuery(STORY_LIST, { q: `  lion   king ${"x".repeat(500)}`, sort: ["oldest", "title"] });
    assert.ok(q.q.startsWith("lion king "), "runs of spaces collapse");
    assert.equal(q.q.length, MAX_SEARCH);
    assert.equal(q.sort, "oldest");
    assert.equal(readListQuery({ ...STORY_LIST, search: false }, { q: "x" }).q, "", "a list without search ignores q");
  });

  it("keeps only meaningful params in links: defaults are left out and the page resets", () => {
    const q = readListQuery(STORY_LIST, { sort: "updated", q: "kite", stage: "ready", page: "3" });
    assert.deepEqual(listParams(STORY_LIST, q), { q: "kite", stage: "ready" });
    assert.equal(listHref("/app/stories", { ...listParams(STORY_LIST, q), page: "3" }, { stage: undefined }), "/app/stories?q=kite", "changing a filter drops it and the page");
    assert.equal(listHref("/app/stories", {}), "/app/stories");
  });

  it("every stage the Stories list offers maps to real story statuses", () => {
    const stages = STORY_LIST.filters!.find((f) => f.param === "stage")!.choices.map((c) => c.value);
    assert.deepEqual(new Set(stages), new Set(Object.keys(STORY_STAGES)));
    const all = Object.values(STORY_STAGES).flat();
    for (const s of ["DIRECTIONS", "CHOOSING", "DEVELOPING", "IMPORTING", "READY", "FAILED"]) assert.ok(all.includes(s as never), `${s} belongs to a stage`);
  });

  it("checks a list link the assistant wants to open: same rules, and refuses what the list does not offer", () => {
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "stage=ready&sort=title"), "/app/stories?sort=title&stage=ready");
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "stage=ready&page=2"), "/app/stories?stage=ready&page=2");
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "sort=updated"), "/app/stories", "the default sort needs no param");
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "stage=gone"), null, "an unknown value is refused, not silently dropped");
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "sort=createdById"), null);
    assert.equal(cleanListHref("/app/stories", STORY_LIST, "redirect=https://evil.example"), null, "params outside the spec are refused");
    assert.equal(cleanListHref("/app/characters", CHARACTER_LIST, "q=mama&sort=name"), "/app/characters?sort=name&q=mama");
    assert.equal(cleanListHref("/app/campaigns", CAMPAIGN_LIST, "status=ACTIVE"), "/app/campaigns?status=ACTIVE");
    assert.equal(cleanListHref("/app/campaigns", CAMPAIGN_LIST, "status=active"), null, "filter values are exact");
  });

  it("every list offers at least one sort, labels every filter, and never repeats a param", () => {
    for (const spec of [STORY_LIST, CHARACTER_LIST, CAMPAIGN_LIST]) {
      assert.ok(spec.sorts.length >= 1);
      const params = (spec.filters ?? []).map((f) => f.param);
      assert.equal(new Set(params).size, params.length);
      for (const p of params) assert.ok(!["q", "sort", "page"].includes(p), `${p} would clash with the list's own params`);
      for (const f of spec.filters ?? []) assert.ok(f.label && f.choices.length && f.choices.every((c) => c.label.trim()));
    }
  });
});
