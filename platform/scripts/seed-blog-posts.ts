/**
 * Loads the launch posts (scripts/content/blog-posts.ts) into the public blog's
 * organisation as DRAFTS, for a platform admin to review and publish in
 * Platform admin -> Blog.
 *
 *   npm run blog:seed
 *
 * Safe to run more than once: a post whose slug already exists is left exactly
 * as it is (it may have been edited or published since), and missing categories
 * are created. Run it on the server with the production .env loaded.
 *
 *   npm run blog:seed -- --update-drafts
 *
 * also refreshes posts that are still drafts and were never edited since they were
 * loaded, with the current wording here. Published or edited posts are never touched.
 *
 *   npm run blog:seed -- --publish=slug-one,slug-two
 *
 * publishes those posts (the platform admin's go-ahead, given on the command line).
 */

import { db } from "@/lib/db";
import type { Principal } from "@/lib/rbac";
import { blogOrganizationId, createCategory, createPost, setPostStatus, updatePost } from "@/server/blog";

import { BLOG_POSTS } from "./content/blog-posts";

async function main() {
  const organizationId = await blogOrganizationId();
  if (!organizationId) {
    console.error("✖ No blog organisation: set BLOG_ORGANIZATION_SLUG (or ORDERS_ORGANIZATION_SLUG) to the operator's organisation slug.");
    process.exit(1);
  }
  // Posts are written as the first platform admin, the way the console would.
  const author = await db.user.findFirst({ where: { isPlatformAdmin: true, status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true, email: true } });
  if (!author) {
    console.error("✖ No active platform admin to write the posts as. Create one with npm run admin:create first.");
    process.exit(1);
  }
  const admin: Principal = { userId: author.id, organizationId: null, role: "SUPER_ADMIN", extraPermissions: [], enabledModules: new Set(), mfa: true };

  const updateDrafts = process.argv.includes("--update-drafts");
  let created = 0;
  let refreshed = 0;
  for (const post of BLOG_POSTS) {
    const existing = await db.blogPost.findFirst({ where: { organizationId, slug: post.slug }, select: { id: true, status: true, createdAt: true, updatedAt: true } });
    if (existing) {
      // "Never edited": updated within a few seconds of being created (the loader's own write).
      const untouched = existing.status === "DRAFT" && existing.updatedAt.getTime() - existing.createdAt.getTime() < 10_000;
      if (updateDrafts && untouched) {
        await updatePost(admin, existing.id, { title: post.title, excerpt: post.excerpt, body: post.body, coverImageUrl: post.coverImageUrl, seoTitle: post.seoTitle, seoDescription: post.seoDescription, seoKeywords: post.seoKeywords });
        await db.blogPost.update({ where: { id: existing.id }, data: { createdAt: new Date(), updatedAt: new Date() } });
        refreshed++;
        console.log(`~ fresh  ${post.slug}`);
      } else {
        console.log(`- kept   ${post.slug} (${existing.status.toLowerCase()}${existing.status === "DRAFT" && !untouched ? ", edited" : ""})`);
      }
      continue;
    }
    let category = await db.blogCategory.findFirst({ where: { organizationId, name: post.category }, select: { id: true } });
    if (!category) category = await createCategory(admin, { name: post.category });
    await createPost(admin, {
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt,
      body: post.body,
      coverImageUrl: post.coverImageUrl,
      categoryId: category.id,
      seoTitle: post.seoTitle,
      seoDescription: post.seoDescription,
      seoKeywords: post.seoKeywords,
      status: "DRAFT",
    });
    created++;
    console.log(`+ draft  ${post.slug}`);
  }
  console.log(`✔ ${created} new draft${created === 1 ? "" : "s"}, ${refreshed} refreshed, ${BLOG_POSTS.length - created - refreshed} kept.`);

  // Publishing is explicit: only the slugs named on the command line.
  const publish = (process.argv.find((a) => a.startsWith("--publish="))?.slice("--publish=".length) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const slug of publish) {
    const post = await db.blogPost.findFirst({ where: { organizationId, slug }, select: { id: true, status: true } });
    if (!post) {
      console.log(`? no post ${slug}`);
      continue;
    }
    if (post.status === "PUBLISHED") {
      console.log(`- live   ${slug}`);
      continue;
    }
    await setPostStatus(admin, post.id, "PUBLISHED");
    console.log(`▲ live   ${slug}`);
  }
  const counts = await db.blogPost.groupBy({ by: ["status"], where: { organizationId }, _count: true });
  console.log(`  blog now: ${counts.map((c) => `${c._count} ${c.status.toLowerCase()}`).join(", ")}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
