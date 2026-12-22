import type { Metadata } from "next";
import Link from "next/link";

import { Composer } from "@/components/marketing/composer";
import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { EmptyState, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePlatform } from "@/lib/session";
import { emailBrand, plansFrom } from "@/server/marketing-campaigns";
import { contactCounts, listContacts, marketingSettings } from "@/server/marketing-contacts";
import { listTemplates } from "@/server/marketing-templates";

export const metadata: Metadata = { title: "Send an email" };
export const dynamic = "force-dynamic";

/** Platform admin -> Marketing -> Send an email: a campaign to a group, or one email. */
export default async function SendMarketingEmailPage({ searchParams }: { searchParams: Promise<{ template?: string; contact?: string; contacts?: string; category?: string; tag?: string }> }) {
  const { principal } = await requirePlatform();
  const q = await searchParams;
  const [templates, facets, counts, brand, plans, settings, contact] = await Promise.all([
    listTemplates(),
    listContacts({}, 1, 1),
    contactCounts(),
    emailBrand(),
    plansFrom(),
    marketingSettings(),
    q.contact ? db.marketingContact.findUnique({ where: { id: q.contact }, select: { id: true, company: true, email: true, status: true } }) : null,
  ]);
  const contactIds = q.contacts === "selection" ? ("selection" as const) : q.contacts ? q.contacts.split(",").filter(Boolean).slice(0, 40) : undefined;

  return (
    <>
      <PageHeader title="Send an email" subtitle="Choose who gets it, pick a template, check the preview and send yourself a test first." />
      <MarketingTabs />
      {templates.length === 0 ? (
        <EmptyState title="Write a template first" action={<Link href="/platform/marketing/templates/new" className="btn-primary">New template</Link>} />
      ) : (
        <Composer
          templates={templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, preheader: t.preheader, heroImage: t.heroImage, body: t.body }))}
          categories={facets.categories}
          tags={facets.tags}
          emailable={counts.emailable}
          brand={brand}
          plansFrom={plans}
          perMinute={settings.perMinute}
          mfa={principal.mfa}
          prefill={{
            templateId: q.template,
            contact: contact && contact.email && contact.status === "ACTIVE" ? { id: contact.id, company: contact.company, email: contact.email } : undefined,
            contactIds,
            category: q.category,
            tag: q.tag,
          }}
        />
      )}
    </>
  );
}
