import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Markdown } from "@/components/blog/markdown";
import { SiteFooter, SiteHeader } from "@/components/landing/site-chrome";
import { JsonLd } from "@/components/seo/json-ld";
import { PRODUCT_NAME } from "@/lib/brand";
import { guideFor, visibleGuides } from "@/server/docs-access";
import { breadcrumbLd, pageMetadata } from "@/lib/seo";
import { siteSeo } from "@/server/seo";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const guide = await guideFor(slug);
  if (!guide) return {};
  const site = await siteSeo();
  return pageMetadata({
    title: `${guide.title} · Docs`,
    description: guide.summary,
    path: `/docs/${guide.slug}`,
    image: guide.sections.find((s) => s.shot)?.shot?.src,
    siteName: PRODUCT_NAME,
    noindex: !site.indexable || guide.audience === "admin",
  });
}

/** One guide: its sections in order, each with a screenshot where it helps. */
export default async function DocGuidePage({ params }: Params) {
  const { slug } = await params;
  // An admin guide does not exist for anyone but a signed-in platform admin.
  const guide = await guideFor(slug);
  if (!guide) notFound();
  const [site, guides] = await Promise.all([siteSeo(), visibleGuides()]);
  const index = guides.findIndex((g) => g.slug === guide.slug);
  const prev = guides[index - 1];
  const next = guides[index + 1];

  return (
    <div className="theme-afro theme-afro-night min-h-screen bg-bg text-ink">
      <JsonLd
        data={breadcrumbLd(site.base, [
          { name: "Home", path: "/" },
          { name: "Docs", path: "/docs" },
          { name: guide.title, path: `/docs/${guide.slug}` },
        ])}
      />
      <SiteHeader />
      <main className="px-4 pb-24 pt-14 sm:px-6">
        <div className="mx-auto grid max-w-[1100px] gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="hidden lg:block">
            <nav className="sticky top-24 space-y-1 text-sm" aria-label="All guides">
              <Link href="/docs" className="mb-3 block text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                All guides
              </Link>
              {guides.map((g) => (
                <Link
                  key={g.slug}
                  href={`/docs/${g.slug}`}
                  aria-current={g.slug === guide.slug ? "page" : undefined}
                  className={g.slug === guide.slug ? "block rounded-lg bg-primary/10 px-3 py-1.5 font-medium text-primary" : "block rounded-lg px-3 py-1.5 text-muted hover:text-ink"}
                >
                  {g.title}
                </Link>
              ))}
            </nav>
          </aside>

          <article className="min-w-0">
            <nav className="text-sm text-muted" aria-label="Breadcrumb">
              <Link href="/" className="hover:text-ink">
                Home
              </Link>
              <span aria-hidden className="mx-2">/</span>
              <Link href="/docs" className="hover:text-ink">
                Docs
              </Link>
              <span aria-hidden className="mx-2">/</span>
              <span>{guide.group}</span>
            </nav>
            <h1 className="mt-4 font-poppins text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{guide.title}</h1>
            <p className="mt-3 text-lg text-muted">{guide.summary}</p>

            {guide.sections.length > 2 && (
              <ol className="mt-6 space-y-1 rounded-2xl border border-primary/15 bg-wash/[0.03] p-4 text-sm" aria-label="On this page">
                {guide.sections.map((s, i) => (
                  <li key={s.heading}>
                    <a href={`#s${i + 1}`} className="text-ink/85 hover:text-primary">
                      {i + 1}. {s.heading}
                    </a>
                  </li>
                ))}
              </ol>
            )}

            <div className="mt-10 space-y-12">
              {guide.sections.map((s, i) => (
                <section key={s.heading} id={`s${i + 1}`} className="scroll-mt-24">
                  <h2 className="font-display text-2xl font-bold text-ink">{s.heading}</h2>
                  <div className="mt-3">
                    <Markdown source={s.body} />
                  </div>
                  {s.shot && (
                    <figure className="mt-5">
                      {/* eslint-disable-next-line @next/next/no-img-element -- static screenshots from public/docs */}
                      <img src={s.shot.src} alt={s.shot.alt} className="w-full rounded-2xl border border-primary/20 shadow-[0_30px_80px_-40px_rgba(245,166,35,0.45)]" loading="lazy" />
                      <figcaption className="mt-2 text-xs text-muted">{s.shot.caption ?? s.shot.alt}</figcaption>
                    </figure>
                  )}
                </section>
              ))}
            </div>

            <nav className="mt-14 grid gap-3 sm:grid-cols-2" aria-label="Next and previous guides">
              {prev ? (
                <Link href={`/docs/${prev.slug}`} className="rounded-2xl border border-primary/15 p-4 hover:border-primary/50">
                  <span className="flex items-center gap-1 text-xs text-muted">
                    <ArrowLeft className="h-3.5 w-3.5" /> Previous
                  </span>
                  <span className="mt-1 block font-medium text-ink">{prev.title}</span>
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link href={`/docs/${next.slug}`} className="rounded-2xl border border-primary/15 p-4 text-right hover:border-primary/50">
                  <span className="flex items-center justify-end gap-1 text-xs text-muted">
                    Next <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                  <span className="mt-1 block font-medium text-ink">{next.title}</span>
                </Link>
              ) : null}
            </nav>
          </article>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
