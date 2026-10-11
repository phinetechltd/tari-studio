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
 */

import { db } from "@/lib/db";
import type { Principal } from "@/lib/rbac";
import { blogOrganizationId, createCategory, createPost } from "@/server/blog";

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

  let created = 0;
  for (const post of BLOG_POSTS) {
    const existing = await db.blogPost.findFirst({ where: { organizationId, slug: post.slug }, select: { status: true } });
    if (existing) {
      console.log(`- kept   ${post.slug} (${existing.status.toLowerCase()})`);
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
  console.log(`✔ ${created} new draft${created === 1 ? "" : "s"}, ${BLOG_POSTS.length - created} already there. Publish them in Platform admin -> Blog.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
