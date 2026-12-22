import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { TemplateEditor } from "@/components/marketing/template-editor";
import { PageHeader } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { requirePlatform } from "@/lib/session";
import { emailBrand, plansFrom } from "@/server/marketing-campaigns";
import { getTemplate } from "@/server/marketing-templates";

export const metadata: Metadata = { title: "Edit email template" };
export const dynamic = "force-dynamic";

export default async function EditMarketingTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatform();
  const { id } = await params;
  const template = await getTemplate(id).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!template) notFound();
  const [brand, plans] = await Promise.all([emailBrand(), plansFrom()]);
  return (
    <>
      <PageHeader title={template.name} subtitle="Edit the words and pictures; the preview shows the email as contacts will see it." back={{ href: "/platform/marketing/templates", label: "Templates" }} />
      <MarketingTabs />
      <TemplateEditor
        id={template.id}
        initial={{ name: template.name, subject: template.subject, preheader: template.preheader ?? "", heroImage: template.heroImage ?? "", body: template.body }}
        brand={brand}
        plansFrom={plans}
      />
    </>
  );
}
