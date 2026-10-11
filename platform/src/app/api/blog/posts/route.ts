import { handler, parseBody } from "@/lib/api";
import { PostBody } from "@/lib/blog";
import { createPost, listPosts } from "@/server/blog";

/**
 * Blog management for platform admins (Platform admin -> Blog). The posts belong to
 * the operator organisation, whose PUBLISHED posts appear on the public blog
 * (src/server/blog.ts); agencies do not keep blogs.
 */

export const GET = handler({ permission: "blog:read", allowPlatform: true }, async ({ principal, searchParams }) => {
  const posts = await listPosts(principal, {
    status: searchParams.get("status") ?? undefined,
    categoryId: searchParams.get("categoryId") ?? undefined,
    q: searchParams.get("q")?.slice(0, 80) ?? undefined,
  });
  return { posts };
});

export const POST = handler({ permission: "blog:write", allowPlatform: true }, async ({ principal, request }) => {
  const input = await parseBody(request, PostBody);
  const post = await createPost(principal, input, request);
  return { post };
});
