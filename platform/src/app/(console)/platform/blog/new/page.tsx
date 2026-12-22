import type { Metadata } from "next";

import { BlogEditor } from "@/components/blog/blog-editor";
import { PageHeader } from "@/components/ui";
import { emptyBlogForm } from "@/lib/blog";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { blogOrganizationId } from "@/server/blog";

export const metadata: Metadata = { title: "New post" };
export const dynamic = "force-dynamic";

export default async function NewBlogPostPage() {
  await requirePlatform();
  const organizationId = (await blogOrganizationId()) ?? "";
  const [categories, brands] = await Promise.all([
    db.blogCategory.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.brand.findMany({ where: { organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <>
      <PageHeader title="New post" subtitle="Draft it with AI or write it yourself, then set the search details and publish." back={{ href: "/platform/blog", label: "All posts" }} />
      <BlogEditor initial={emptyBlogForm} categories={categories} brands={brands} canAi />
    </>
  );
}
