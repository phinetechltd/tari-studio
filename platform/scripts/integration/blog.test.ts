import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";

import type { ApiError } from "@/lib/api";
import { can } from "@/lib/rbac";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { createCategory, createPost, deleteCategory, deletePost, generateBlogDraft, getPublicPost, listPosts, listPublicPosts, setPostStatus, updatePost } from "@/server/blog";

import { addMember, makeOrg, makeUser, principal, rejection, uid } from "./_helpers";

/**
 * The blog module, against the real test database. Platform admins write it for
 * the operator organisation (BLOG_ORGANIZATION_SLUG); agencies cannot. Slugs stay
 * unique, status flows DRAFT -> PUBLISHED -> ARCHIVED, and only the operator's
 * published posts are visible on the public side.
 */

let admin = principal({ role: "SUPER_ADMIN", organizationId: null, userId: "pending", mfa: true });

/** A fresh operator organisation the blog writes to, for one test. */
async function operator() {
  const slug = `blog-${uid()}`;
  const org = await makeOrg({ name: "Operator", status: "ACTIVE" });
  await db.organization.update({ where: { id: org.id }, data: { slug } });
  process.env.BLOG_ORGANIZATION_SLUG = slug;
  resetEnvCache();
  return org;
}

async function ownerIn(orgId: string) {
  const { user } = await makeUser();
  await addMember(user.id, orgId, "OWNER");
  return principal({ userId: user.id, organizationId: orgId, role: "OWNER" });
}

describe("blog", () => {
  const savedBlog = process.env.BLOG_ORGANIZATION_SLUG;
  before(async () => {
    const { user } = await makeUser({ isPlatformAdmin: true });
    admin = principal({ role: "SUPER_ADMIN", organizationId: null, userId: user.id, mfa: true });
  });
  afterEach(() => {
    if (savedBlog === undefined) delete process.env.BLOG_ORGANIZATION_SLUG;
    else process.env.BLOG_ORGANIZATION_SLUG = savedBlog;
    resetEnvCache();
  });

  it("is written by platform admins only, never by an agency", async () => {
    const op = await operator();
    const agency = await makeOrg();
    const owner = await ownerIn(agency.id);
    assert.equal(can(owner, "blog:write"), false, "no organisation role has the blog");
    assert.equal(can(owner, "blog:read"), false);
    const refused = await rejection(() => createPost(owner, { title: "Our agency news" }));
    assert.equal((refused as ApiError).status, 403);
    assert.equal(((await rejection(() => listPosts(owner))) as ApiError).status, 403);
    assert.equal(((await rejection(() => generateBlogDraft(owner, { topic: "Selling tea on WhatsApp" }))) as ApiError).status, 403);

    const post = await createPost(admin, { title: "Hello from the platform" });
    assert.equal(post.organizationId, op.id, "the post belongs to the operator organisation");
  });

  it("creates posts with unique slugs from the title", async () => {
    await operator();
    const first = await createPost(admin, { title: "Hello, Nairobi!" });
    const second = await createPost(admin, { title: "Hello, Nairobi!" });
    assert.equal(first.slug, "hello-nairobi");
    assert.equal(second.slug, "hello-nairobi-2");
    assert.equal(first.status, "DRAFT");
    const custom = await createPost(admin, { title: "Anything", slug: "My Custom Link" });
    assert.equal(custom.slug, "my-custom-link");
  });

  it("flows DRAFT -> PUBLISHED -> DRAFT and refuses to delete a live post", async () => {
    await operator();
    const post = await createPost(admin, { title: "Launch post" });

    const published = await setPostStatus(admin, post.id, "PUBLISHED");
    assert.equal(published.status, "PUBLISHED");
    assert.ok(published.publishedAt);

    const draft = await setPostStatus(admin, post.id, "DRAFT");
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.publishedAt, null);
    const again = await setPostStatus(admin, post.id, "PUBLISHED");
    assert.ok(again.publishedAt && published.publishedAt && again.publishedAt >= published.publishedAt);

    await assert.rejects(deletePost(admin, post.id), /unpublish/i);
    await setPostStatus(admin, post.id, "ARCHIVED");
    await deletePost(admin, post.id);
    await assert.rejects(setPostStatus(admin, post.id, "DRAFT"), /not found/i);
  });

  it("updates only the fields that were sent", async () => {
    await operator();
    const post = await createPost(admin, { title: "Original title", excerpt: "First excerpt", body: "Some body text" });
    const renamed = await updatePost(admin, post.id, { title: "A better title" });
    assert.equal(renamed.title, "A better title");
    assert.equal(renamed.excerpt, "First excerpt");
    assert.equal(renamed.body, "Some body text");
    assert.equal(renamed.slug, "original-title");
  });

  it("never touches another organisation's old posts", async () => {
    await operator();
    const agency = await makeOrg();
    // A post an agency kept before the blog became platform-only.
    const old = await db.blogPost.create({ data: { organizationId: agency.id, title: "Old agency post", slug: `old-${uid()}` } });
    await assert.rejects(updatePost(admin, old.id, { title: "Stolen" }), /not found/i);
    await assert.rejects(deletePost(admin, old.id), /not found/i);
    assert.equal((await listPosts(admin)).some((p) => p.id === old.id), false);
  });

  it("links posts to categories and detaches them on category delete", async () => {
    await operator();
    const cat = await createCategory(admin, { name: "Case studies" });
    const post = await createPost(admin, { title: "A win", categoryId: cat.id });
    assert.equal(post.category?.slug, "case-studies");
    assert.equal((await listPosts(admin, { categoryId: cat.id })).length, 1);
    await deleteCategory(admin, cat.id);
    const after = await listPosts(admin);
    assert.equal(after.length, 1);
    assert.equal(after[0]!.category, null);
  });

  it("drafts a post with the stand-in model", async () => {
    await operator();
    const draft = await generateBlogDraft(admin, { topic: "Selling tea on WhatsApp" });
    assert.match(draft.title, /Selling tea on WhatsApp/);
    assert.match(draft.body, /## /);
  });

  it("shows only the operator organisation's published posts on the public blog", async () => {
    const op = await operator();
    const publicPost = await createPost(admin, { title: "Public hello", excerpt: "For everyone" });
    await setPostStatus(admin, publicPost.id, "PUBLISHED");
    const hidden = await createPost(admin, { title: "Hidden one", noindex: true });
    await setPostStatus(admin, hidden.id, "PUBLISHED");
    await createPost(admin, { title: "Still drafting" });
    const agency = await makeOrg();
    await db.blogPost.create({ data: { organizationId: agency.id, title: "Someone else's", slug: "someone-elses", status: "PUBLISHED", publishedAt: new Date() } });

    const listing = await listPublicPosts();
    assert.deepEqual(listing.posts.map((p) => p.slug), ["public-hello"]);
    assert.equal((await getPublicPost("public-hello")).post?.title, "Public hello");
    assert.equal((await getPublicPost("still-drafting")).post, null);
    assert.equal((await getPublicPost("hidden-one")).post?.noindex, true, "reachable by link, kept off the index");
    assert.equal((await db.blogPost.findUniqueOrThrow({ where: { id: publicPost.id } })).organizationId, op.id);
  });
});
