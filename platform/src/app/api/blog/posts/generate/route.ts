import { handler, parseBody } from "@/lib/api";
import { GenerateBody } from "@/lib/blog";
import { db } from "@/lib/db";
import { blogOrganizationId, generateBlogDraft } from "@/server/blog";

/**
 * Draft a post with AI, for platform admins writing the operator's blog (metered
 * as `blog_post` on the platform's managed models). The result is a draft only;
 * nothing is saved until the editor does.
 */
export const POST = handler({ permission: "blog:write", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, GenerateBody);
  const organizationId = (await blogOrganizationId()) ?? "";
  const [category, brand] = await Promise.all([
    input.categoryId
      ? db.blogCategory.findFirst({ where: { id: input.categoryId, organizationId }, select: { name: true } })
      : null,
    input.brandId
      ? db.brand.findFirst({ where: { id: input.brandId, organizationId }, select: { name: true } })
      : null,
  ]);
  const draft = await generateBlogDraft(principal, {
    topic: input.topic,
    tone: input.tone,
    keywords: input.keywords,
    categoryName: category?.name,
    brandName: brand?.name,
  });
  return { draft };
});
