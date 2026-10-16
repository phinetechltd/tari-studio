import type { Metadata } from "next";

import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { TemplateEditor } from "@/components/marketing/template-editor";
import { PageHeader } from "@/components/ui";
import { requirePlatform } from "@/lib/session";
import { emailBrand, plansFrom } from "@/server/marketing-campaigns";

export const metadata: Metadata = { title: "New email template" };
export const dynamic = "force-dynamic";

const STARTER = `## Hello {{company|there}},

Write your message here. Keep it short: what you offer, why it helps them, and one clear next step.

- A first benefit
- A second benefit

[button: Start free](/signup)

Questions? Just reply to this email.`;

export default async function NewMarketingTemplatePage() {
  await requirePlatform();
  const [brand, plans] = await Promise.all([emailBrand(), plansFrom()]);
  return (
    <>
      <PageHeader title="New email template" subtitle="Start from this outline, or copy one of the ready templates." back={{ href: "/platform/marketing/templates", label: "Templates" }} />
      <MarketingTabs />
      <TemplateEditor id={null} initial={{ name: "", subject: "", preheader: "", heroImage: "", body: STARTER }} brand={brand} plansFrom={plans} />
    </>
  );
}
