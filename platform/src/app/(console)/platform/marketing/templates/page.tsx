import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { TemplateCardActions } from "@/components/marketing/template-card-actions";
import { EmptyState, PageHeader, formatDateTime } from "@/components/ui";
import { EXAMPLE_VALUES, renderMarketingEmail } from "@/lib/marketing-email";
import { requirePlatform } from "@/lib/session";
import { emailBrand, plansFrom } from "@/server/marketing-campaigns";
import { listTemplates } from "@/server/marketing-templates";

export const metadata: Metadata = { title: "Email templates" };
export const dynamic = "force-dynamic";

/** Platform admin -> Marketing -> Templates: the email designs, each shown as it will look. */
export default async function MarketingTemplatesPage() {
  await requirePlatform();
  const [templates, brand, plans] = await Promise.all([listTemplates(), emailBrand(), plansFrom()]);

  return (
    <>
      <PageHeader
        title="Email templates"
        subtitle="Ready designs in the company look. Edit the words and pictures; the header, colours, footer and unsubscribe link are added to every email."
        actions={
          <Link href="/platform/marketing/templates/new" className="btn-primary">
            <Plus className="h-4 w-4" /> New template
          </Link>
        }
      />
      <MarketingTabs />
      {templates.length === 0 ? (
        <EmptyState title="No templates yet" action={<Link href="/platform/marketing/templates/new" className="btn-primary">Write one</Link>} />
      ) : (
        <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => {
            const html = renderMarketingEmail({ ...t, values: { ...EXAMPLE_VALUES, plans_from: plans || EXAMPLE_VALUES.plans_from }, brand, unsubscribeUrl: null }).html;
            return (
              <li key={t.id} className="card flex flex-col overflow-hidden">
                <Link href={`/platform/marketing/templates/${t.id}`} className="relative block h-64 overflow-hidden border-b border-line bg-[#f6efe2]" aria-label={`Edit ${t.name}`}>
                  {/* A scaled-down live render of the email; the link on top takes the clicks. */}
                  <iframe title={`${t.name} preview`} srcDoc={html} sandbox="" tabIndex={-1} aria-hidden className="pointer-events-none absolute left-0 top-0 h-[1000px] w-[200%] origin-top-left scale-50 border-0" />
                </Link>
                <div className="flex flex-1 flex-col p-4">
                  <Link href={`/platform/marketing/templates/${t.id}`} className="font-semibold text-ink hover:text-primary">
                    {t.name}
                  </Link>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">{t.subject}</p>
                  <p className="mt-2 text-xs text-muted">Edited {formatDateTime(t.updatedAt)}</p>
                  <div className="mt-auto pt-3">
                    <TemplateCardActions id={t.id} name={t.name} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
