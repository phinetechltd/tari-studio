import type { MetadataRoute } from "next";

import { env } from "@/lib/env";
import { DOC_GUIDES } from "@/lib/docs";
import { sitemapPosts } from "@/server/blog";

export const dynamic = "force-dynamic";

/** When each page's content last changed in a way worth re-crawling for. Bump on real edits. */
const PAGES: Array<{ path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly"; updated: string; images?: string[] }> = [
  { path: "", priority: 1, changeFrequency: "weekly", updated: "2026-10-10", images: ["/showcase/showreel.jpg", "/showcase/tari-poster.jpg", "/showcase/tari-ad-24s.jpg"] },
  { path: "/pricing", priority: 0.9, changeFrequency: "weekly", updated: "2026-10-04" },
  { path: "/blog", priority: 0.8, changeFrequency: "weekly", updated: "2026-10-05" },
  { path: "/docs", priority: 0.8, changeFrequency: "monthly", updated: "2026-10-10" },
  // Guides for platform admins are never listed.
  ...DOC_GUIDES.filter((g) => g.audience !== "admin").map((g) => ({ path: `/docs/${g.slug}`, priority: 0.6, changeFrequency: "monthly" as const, updated: "2026-10-11" })),
  { path: "/signup", priority: 0.7, changeFrequency: "monthly", updated: "2026-10-03" },
  { path: "/login", priority: 0.4, changeFrequency: "yearly", updated: "2026-10-03" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly", updated: "2026-12-18" },
  { path: "/refunds", priority: 0.3, changeFrequency: "yearly", updated: "2026-12-18" },
  { path: "/acceptable-use", priority: 0.3, changeFrequency: "yearly", updated: "2026-12-18" },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly", updated: "2026-12-18" },
  { path: "/cookies", priority: 0.3, changeFrequency: "yearly", updated: "2026-10-03" },
];

/** The public pages and every published blog post, for search engines (submit /sitemap.xml in Search Console). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = env().APP_BASE_URL.replace(/\/$/, "");
  const posts = await sitemapPosts().catch(() => []);
  return [
    ...PAGES.map((p) => ({
      url: `${base}${p.path}`,
      lastModified: new Date(`${p.updated}T00:00:00+03:00`),
      changeFrequency: p.changeFrequency,
      priority: p.priority,
      ...(p.images ? { images: p.images.map((i) => `${base}${i}`) } : {}),
    })),
    ...posts.map((post) => ({
      url: `${base}/blog/${post.slug}`,
      lastModified: post.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
