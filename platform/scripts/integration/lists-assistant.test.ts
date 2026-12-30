import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { defaultAssistantConfig } from "@/lib/assistant-config";
import { db } from "@/lib/db";
import { readListQuery } from "@/lib/list-query";
import { CAMPAIGN_LIST, CHARACTER_LIST, STORY_LIST } from "@/lib/list-specs";
import { pageRequest } from "@/lib/pagination";
import type { Principal } from "@/lib/rbac";
import { applyProposal, resolveOpenPath, runToolCall, type ToolContext } from "@/server/assistant-tools";
import { listCampaignsPage } from "@/server/campaigns";
import { listCharactersPage } from "@/server/characters";
import { listStoriesPage } from "@/server/stories";

import { addMember, makeOrg, makeUser } from "./_helpers";

/**
 * Lists (sort, search, filters, pages) and the assistant's tools for finding, opening and tidying
 * stories and Studio projects. Proves the boundaries: another team's ids find nothing, a role
 * without the permission is refused, nothing changes before Apply, and links only go where the
 * list's own spec allows.
 */

const MODULES = ["AI_CONTENT", "CAMPAIGN_TRACKING", "CONTENT_STUDIO"];

async function member(orgId: string, role = "OWNER") {
  const { user } = await makeUser();
  await addMember(user.id, orgId, role);
  const principal: Principal = { userId: user.id, organizationId: orgId, role: role as Principal["role"], extraPermissions: [], enabledModules: new Set(MODULES), mfa: true };
  return principal;
}

const ctxOf = (principal: Principal): ToolContext => ({ principal, organizationId: principal.organizationId!, tier: "paid", pictures: [] });

async function story(orgId: string, userId: string, title: string, status = "READY", extra: { createdAt?: Date; scenes?: number; archived?: boolean } = {}) {
  const s = await db.story.create({
    data: {
      organizationId: orgId,
      createdById: userId,
      title,
      idea: `An idea about ${title.toLowerCase()}`,
      genres: ["comedy"],
      structure: "three-act",
      controls: {},
      format: "short",
      status,
      ...(extra.createdAt ? { createdAt: extra.createdAt } : {}),
      ...(extra.archived ? { archivedAt: new Date() } : {}),
    },
  });
  for (let i = 1; i <= (extra.scenes ?? 0); i++) {
    await db.storyScene.create({ data: { storyId: s.id, organizationId: orgId, position: i, data: { title: `Scene ${i} of ${title}` } } });
  }
  return s;
}

describe("lists and the assistant's organizing tools", () => {
  after(async () => {
    await db.$disconnect();
  });

  it("pages, sorts, searches and filters stories, inside the team only", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const other = await makeOrg();
    const outsider = await member(other.id);
    const day = (n: number) => new Date(Date.UTC(2026, 0, n));
    await story(org.id, owner.userId, "Banana Kite", "READY", { createdAt: day(3) });
    await story(org.id, owner.userId, "Apple Drum", "DEVELOPING", { createdAt: day(1) });
    await story(org.id, owner.userId, "Cherry Lamp", "FAILED", { createdAt: day(2) });
    await story(org.id, owner.userId, "Old Kite", "READY", { archived: true });
    await story(other.id, outsider.userId, "Banana Kite elsewhere", "READY");

    const all = await listStoriesPage(org.id, readListQuery(STORY_LIST, { sort: "title" }), pageRequest(1, 2));
    assert.deepEqual(all.items.map((s) => s.title), ["Apple Drum", "Banana Kite"], "first page, A to Z");
    assert.equal(all.total, 3, "archived and other teams' stories are not counted");
    assert.equal(all.pages, 2);
    const second = await listStoriesPage(org.id, readListQuery(STORY_LIST, { sort: "title" }), pageRequest(2, 2));
    assert.deepEqual(second.items.map((s) => s.title), ["Cherry Lamp"]);

    const oldest = await listStoriesPage(org.id, readListQuery(STORY_LIST, { sort: "oldest" }), pageRequest(1, 10));
    assert.deepEqual(oldest.items.map((s) => s.title), ["Apple Drum", "Cherry Lamp", "Banana Kite"]);

    const ready = await listStoriesPage(org.id, readListQuery(STORY_LIST, { stage: "ready" }), pageRequest(1, 10));
    assert.deepEqual(ready.items.map((s) => s.title), ["Banana Kite"]);
    assert.equal(ready.all, 3, "the total before filtering, for '1 of 3 stories'");

    const kite = await listStoriesPage(org.id, readListQuery(STORY_LIST, { q: "kite" }), pageRequest(1, 10));
    assert.deepEqual(kite.items.map((s) => s.title), ["Banana Kite"], "search reads title and idea, not other teams");

    const archived = await listStoriesPage(org.id, readListQuery(STORY_LIST, { show: "archived" }), pageRequest(1, 10));
    assert.deepEqual(archived.items.map((s) => s.title), ["Old Kite"]);

    const bogus = await listStoriesPage(org.id, readListQuery(STORY_LIST, { sort: "createdById", stage: "x" }), pageRequest(1, 10));
    assert.equal(bogus.total, 3, "unknown sort and filter values change nothing");
  });

  it("searches and sorts characters and campaigns", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    for (const name of ["Zawadi", "Baraka", "Amani"]) await db.character.create({ data: { organizationId: org.id, name, description: `${name} the guide`, createdById: owner.userId } });
    const byName = await listCharactersPage(org.id, readListQuery(CHARACTER_LIST, { sort: "name" }), pageRequest(1, 10));
    assert.deepEqual(byName.items.map((c) => c.name), ["Amani", "Baraka", "Zawadi"]);
    const found = await listCharactersPage(org.id, readListQuery(CHARACTER_LIST, { q: "bara" }), pageRequest(1, 10));
    assert.deepEqual(found.items.map((c) => c.name), ["Baraka"]);
    assert.equal(found.all, 3);

    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Kite Co", slug: `kite-${org.id}`, brandNumber: "B-1", createdById: owner.userId } });
    for (const [name, status] of [["Beta launch", "ACTIVE"], ["Alpha teaser", "DRAFT"], ["Gamma old", "ARCHIVED"]] as const) {
      await db.campaign.create({ data: { organizationId: org.id, brandId: brand.id, name, status, campaignNumber: `C-${name.slice(0, 3)}-${org.id.slice(-4)}`, source: "DIRECT", createdById: owner.userId } });
    }
    const q = (p: Record<string, string>) => readListQuery(CAMPAIGN_LIST, p);
    const named = await listCampaignsPage(owner, { status: q({ sort: "name" }).filters.status, sort: "name" }, pageRequest(1, 10));
    assert.deepEqual(named.items.map((c) => c.name), ["Alpha teaser", "Beta launch"], "archived campaigns stay out unless asked for");
    const archived = await listCampaignsPage(owner, { status: q({ status: "ARCHIVED" }).filters.status }, pageRequest(1, 10));
    assert.deepEqual(archived.items.map((c) => c.name), ["Gamma old"]);
    const searched = await listCampaignsPage(owner, { q: "teaser" }, pageRequest(1, 10));
    assert.deepEqual(searched.items.map((c) => c.name), ["Alpha teaser"]);
  });

  it("lists stories and projects for the assistant, and never another team's", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const other = await makeOrg();
    const outsider = await member(other.id);
    await story(org.id, owner.userId, "Our Lion Story", "READY", { scenes: 2 });
    await story(other.id, outsider.userId, "Their Secret Story", "READY");
    await db.studioThread.create({ data: { organizationId: org.id, createdById: owner.userId, title: "Our Studio Project" } });
    await db.studioThread.create({ data: { organizationId: other.id, createdById: outsider.userId, title: "Their Studio Project" } });

    const config = defaultAssistantConfig();
    const stories = await runToolCall(ctxOf(owner), config, "list_stories", {});
    assert.equal(stories.kind, "text");
    const text = (stories as { text: string }).text;
    assert.match(text, /Our Lion Story · storybook ready · 2 scenes/);
    assert.doesNotMatch(text, /Their Secret/);
    assert.match(text, /<untrusted/, "titles people wrote reach the model as data, not instructions");

    const projects = await runToolCall(ctxOf(owner), config, "list_projects", {});
    assert.match((projects as { text: string }).text, /Our Studio Project/);
    assert.doesNotMatch((projects as { text: string }).text, /Their Studio Project/);

    const filtered = await runToolCall(ctxOf(owner), config, "list_stories", { stage: "failed" });
    assert.equal((filtered as { text: string }).text, "No stories match.");
    const bad = await runToolCall(ctxOf(owner), config, "list_stories", { stage: "deleted" });
    assert.equal(bad.kind, "error", "arguments are validated");
  });

  it("opens only allowed screens, filters and this team's own records", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const other = await makeOrg();
    const outsider = await member(other.id);
    const mine = await story(org.id, owner.userId, "Mine");
    const theirs = await story(other.id, outsider.userId, "Theirs");
    const project = await db.studioThread.create({ data: { organizationId: org.id, createdById: owner.userId, title: "P" } });
    const theirProject = await db.studioThread.create({ data: { organizationId: other.id, createdById: outsider.userId, title: "Q" } });
    const ctx = ctxOf(owner);

    assert.equal(await resolveOpenPath(ctx, "/app/stories"), "/app/stories");
    assert.equal(await resolveOpenPath(ctx, "/app/stories/"), "/app/stories");
    assert.equal(await resolveOpenPath(ctx, "/app/stories?stage=ready&sort=title"), "/app/stories?sort=title&stage=ready");
    assert.equal(await resolveOpenPath(ctx, "/app/stories?stage=nope"), null);
    assert.equal(await resolveOpenPath(ctx, `/app/stories/${mine.id}`), `/app/stories/${mine.id}`);
    assert.equal(await resolveOpenPath(ctx, `/app/stories/${theirs.id}`), null, "another team's story is never linked");
    assert.equal(await resolveOpenPath(ctx, `/content?project=${project.id}`), `/content?project=${project.id}`);
    assert.equal(await resolveOpenPath(ctx, `/content?project=${theirProject.id}`), null);
    assert.equal(await resolveOpenPath(ctx, `/content?project=${project.id}&prompt=hi`), null, "only the project param");
    for (const bad of ["https://evil.example/app", "//evil.example", "/platform", "/api/stories", "/app/settings?next=//evil.example", "/app/stories/../../platform", "javascript:alert(1)"]) {
      assert.equal(await resolveOpenPath(ctx, bad), null, bad);
    }

    const out = await runToolCall(ctx, defaultAssistantConfig(), "open_page", { path: "/app/stories?stage=ready", label: "Finished storybooks" });
    assert.equal(out.kind, "proposal");
    const p = (out as { proposal: { href?: string; args: Record<string, unknown> } }).proposal;
    assert.equal(p.href, "/app/stories?stage=ready");
    const applied = await applyProposal(ctx, defaultAssistantConfig(), "open_page", p.args);
    assert.equal(applied.href, "/app/stories?stage=ready", "Apply re-checks the link and goes to the same place");
  });

  it("tidies a story only on Apply, under the person's own role, inside their team", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const analyst = await member(org.id, "ANALYST");
    const other = await makeOrg();
    const outsider = await member(other.id);
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Sunrise", slug: `sun-${org.id}`, brandNumber: "B-1", createdById: owner.userId } });
    const theirBrand = await db.brand.create({ data: { organizationId: other.id, name: "Elsewhere", slug: `else-${other.id}`, brandNumber: "B-1", createdById: outsider.userId } });
    const s = await story(org.id, owner.userId, "Working Title");
    const config = defaultAssistantConfig();

    const out = await runToolCall(ctxOf(owner), config, "organize_story", { storyId: s.id, title: "The Red Kite", brandId: brand.id });
    assert.equal(out.kind, "proposal");
    const proposal = (out as { proposal: { summary: string; args: Record<string, unknown> } }).proposal;
    assert.match(proposal.summary, /rename it to “The Red Kite”, file it under Sunrise/);
    assert.equal((await db.story.findUnique({ where: { id: s.id } }))!.title, "Working Title", "nothing changes before Apply");

    const refused = await runToolCall(ctxOf(analyst), config, "organize_story", { storyId: s.id, archived: true });
    assert.equal(refused.kind, "error", "a role without the permission is refused");
    await assert.rejects(() => applyProposal(ctxOf(analyst), config, "organize_story", proposal.args), /role/i);

    const foreign = await runToolCall(ctxOf(outsider), config, "organize_story", { storyId: s.id, archived: true });
    assert.equal(foreign.kind, "error", "another team cannot touch it");
    const foreignBrand = await runToolCall(ctxOf(owner), config, "organize_story", { storyId: s.id, brandId: theirBrand.id });
    assert.equal(foreignBrand.kind, "error", "another team's brand cannot be used");
    const empty = await runToolCall(ctxOf(owner), config, "organize_story", { storyId: s.id });
    assert.equal(empty.kind, "error", "a change has to be named");

    await applyProposal(ctxOf(owner), config, "organize_story", proposal.args);
    const after1 = await db.story.findUnique({ where: { id: s.id } });
    assert.equal(after1!.title, "The Red Kite");
    assert.equal(after1!.brandId, brand.id);

    const archive = await applyProposal(ctxOf(owner), config, "organize_story", { storyId: s.id, archived: true });
    assert.equal(archive.href, "/app/stories?show=archived", "the result is shown where it went");
    assert.ok((await db.story.findUnique({ where: { id: s.id } }))!.archivedAt);
    const renameArchived = await runToolCall(ctxOf(owner), config, "organize_story", { storyId: s.id, title: "Again" });
    assert.equal(renameArchived.kind, "error", "an archived story is restored before it is changed");
    await applyProposal(ctxOf(owner), config, "organize_story", { storyId: s.id, archived: false });
    assert.equal((await db.story.findUnique({ where: { id: s.id } }))!.archivedAt, null);
    assert.ok(await db.auditLog.findFirst({ where: { entity: "Story", entityId: s.id, action: "ARCHIVE" } }), "archiving is audited");
  });

  it("tidies a Studio project and prepares a story scene only inside the team", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const other = await makeOrg();
    const outsider = await member(other.id);
    const project = await db.studioThread.create({ data: { organizationId: org.id, createdById: owner.userId, title: "Untitled project" } });
    const config = defaultAssistantConfig();

    const out = await runToolCall(ctxOf(owner), config, "organize_project", { projectId: project.id, title: "Kite ads" });
    assert.equal(out.kind, "proposal");
    assert.equal((await db.studioThread.findUnique({ where: { id: project.id } }))!.title, "Untitled project");
    await applyProposal(ctxOf(owner), config, "organize_project", { projectId: project.id, title: "Kite ads" });
    assert.equal((await db.studioThread.findUnique({ where: { id: project.id } }))!.title, "Kite ads");
    await assert.rejects(() => applyProposal(ctxOf(outsider), config, "organize_project", { projectId: project.id, archived: true }), /not found/i);
    assert.equal((await db.studioThread.findUnique({ where: { id: project.id } }))!.archivedAt, null, "another team could not archive it");

    const draft = await story(org.id, owner.userId, "Draft", "DEVELOPING", { scenes: 1 });
    const ready = await story(org.id, owner.userId, "Ready", "READY", { scenes: 2 });
    const notReady = await runToolCall(ctxOf(owner), config, "produce_scene", { storyId: draft.id, scene: 1 });
    assert.match((notReady as { message: string }).message, /not ready/);
    const noScene = await runToolCall(ctxOf(owner), config, "produce_scene", { storyId: ready.id, scene: 9 });
    assert.match((noScene as { message: string }).message, /no scene 9/);
    const foreign = await runToolCall(ctxOf(outsider), config, "produce_scene", { storyId: ready.id, scene: 1 });
    assert.equal(foreign.kind, "error");
    const ok = await runToolCall(ctxOf(owner), config, "produce_scene", { storyId: ready.id, scene: 2 });
    assert.equal(ok.kind, "proposal");
    assert.match((ok as { proposal: { summary: string } }).proposal.summary, /scene 2 \(“Scene 2 of Ready”\) of “Ready”.*price/);
    assert.equal(await db.studioMessage.count({ where: { thread: { organizationId: org.id } } }), 0, "nothing is prepared before Apply");
  });

  it("lets the admin switch each new tool off, and then it is refused", async () => {
    const org = await makeOrg();
    const owner = await member(org.id);
    const config = defaultAssistantConfig();
    for (const key of ["list_stories", "list_projects", "organize_story", "organize_project", "produce_scene"] as const) {
      assert.equal(config.tools[key]?.enabled, true, `${key} is on by default`);
      const off = { ...config, tools: { ...config.tools, [key]: { enabled: false, paidOnly: false } } };
      const r = await runToolCall(ctxOf(owner), off, key, {});
      assert.equal(r.kind, "error", `${key} refused when switched off`);
    }
  });
});
