import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter, SiteHeader } from "@/components/landing/site-chrome";
import { JsonLd } from "@/components/seo/json-ld";
import { PRODUCT_NAME } from "@/lib/brand";
import { DOC_GROUPS } from "@/lib/docs";
import { breadcrumbLd, pageMetadata } from "@/lib/seo";
import { visibleGuides } from "@/server/docs-access";
import { siteSeo } from "@/server/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const site = await siteSeo();
  return pageMetadata({
    title: "Docs",
    description: `Step-by-step guides with screenshots for ${PRODUCT_NAME}: the Studio, AK1 and AK2, scripts, attachments, publishing, WhatsApp, Autopilot and billing.`,
    path: "/docs",
    siteName: PRODUCT_NAME,
    noindex: !site.indexable,
  });
}

/** The user guide's contents: every guide, grouped the way people use the product. */
export default async function DocsIndexPage() {
  // Guides for platform admins are listed only for a signed-in platform admin.
  const [site, guides] = await Promise.all([siteSeo(), visibleGuides()]);
  return (
    <div className="theme-afro theme-afro-night min-h-screen bg-bg text-ink">
      <JsonLd data={breadcrumbLd(site.base, [{ name: "Home", path: "/" }, { name: "Docs", path: "/docs" }])} />
      <SiteHeader />
      <main>
        <section className="relative overflow-hidden px-4 pb-6 pt-20 sm:px-6">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(45%_60%_at_50%_0%,rgba(245,166,35,0.18),transparent_70%)]" />
          <div className="relative mx-auto max-w-3xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Docs</p>
            <h1 className="mt-3 font-poppins text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">
              How to use <span className="text-brand-gradient">{PRODUCT_NAME}</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-muted">Short guides with screenshots, from your first ad to the WhatsApp chat that closes the sale.</p>
          </div>
        </section>
        <div className="mx-auto max-w-[1100px] space-y-12 px-4 pb-24 pt-8 sm:px-6">
          {DOC_GROUPS.filter((group) => guides.some((g) => g.group === group)).map((group) => (
            <section key={group} aria-labelledby={`g-${group.replace(/\s+/g, "-")}`}>
              <h2 id={`g-${group.replace(/\s+/g, "-")}`} className="font-display text-2xl font-bold text-ink">
                {group}
              </h2>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {guides.filter((g) => g.group === group).map((g) => {
                  const cover = g.sections.find((s) => s.shot)?.shot;
                  return (
                    <li key={g.slug}>
                      <Link href={`/docs/${g.slug}`} className="group flex h-full flex-col overflow-hidden rounded-3xl border border-primary/15 bg-wash/[0.03] transition-colors hover:border-primary/50">
                        {cover ? (
                          // eslint-disable-next-line @next/next/no-img-element -- static screenshots from public/docs
                          <img src={cover.src} alt="" className="aspect-[16/10] w-full border-b border-primary/10 object-cover object-top" loading="lazy" />
                        ) : null}
                        <div className="flex flex-1 flex-col p-5">
                          <h3 className="font-display text-lg font-bold text-ink group-hover:text-primary">{g.title}</h3>
                          <p className="mt-1 flex-1 text-sm text-muted">{g.summary}</p>
                          <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
                            Read the guide <ArrowRight className="h-4 w-4" />
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <p className="text-center text-sm text-muted">
            More tips on the{" "}
            <Link href="/blog" className="text-primary hover:underline">
              blog
            </Link>
            . Still stuck? Ask the assistant inside the app.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
