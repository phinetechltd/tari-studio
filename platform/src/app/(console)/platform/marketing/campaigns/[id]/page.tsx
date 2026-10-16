import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CampaignView } from "@/components/marketing/campaign-view";
import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { PageHeader } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { EXAMPLE_VALUES, renderMarketingEmail } from "@/lib/marketing-email";
import { requirePlatform } from "@/lib/session";
import { campaignDetail, emailBrand, plansFrom } from "@/server/marketing-campaigns";
import { marketingSettings } from "@/server/marketing-contacts";

export const metadata: Metadata = { title: "Campaign" };
export const dynamic = "force-dynamic";

/** One campaign: progress while it sends, who got it, and the email as sent. */
export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatform();
  const { id } = await params;
  const detail = await campaignDetail(id).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!detail) notFound();
  const [brand, plans, settings] = await Promise.all([emailBrand(), plansFrom(), marketingSettings()]);
  const c = detail.campaign;
  const html = renderMarketingEmail({ subject: c.subject, preheader: c.preheader, heroImage: c.heroImage, body: c.body, values: { ...EXAMPLE_VALUES, plans_from: plans || EXAMPLE_VALUES.plans_from }, brand, unsubscribeUrl: null }).html;

  return (
    <>
      <PageHeader title={c.name} subtitle={c.kind === "SINGLE" ? "One email" : `A campaign to ${c.total.toLocaleString("en-KE")} contacts`} back={{ href: "/platform/marketing", label: "Campaigns" }} />
      <MarketingTabs />
      <CampaignView id={c.id} initial={JSON.parse(JSON.stringify(detail))} previewHtml={html} perMinute={settings.perMinute} />
    </>
  );
}
