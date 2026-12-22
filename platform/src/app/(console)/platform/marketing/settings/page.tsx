import type { Metadata } from "next";
import Link from "next/link";

import { MarketingSettingsForm } from "@/components/marketing/settings-form";
import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { Notice, PageHeader } from "@/components/ui";
import { env } from "@/lib/env";
import { requirePlatform } from "@/lib/session";
import { marketingSettings } from "@/server/marketing-contacts";

export const metadata: Metadata = { title: "Marketing settings" };
export const dynamic = "force-dynamic";

/** How fast campaigns go out, and the footer every marketing email carries. */
export default async function MarketingSettingsPage() {
  await requirePlatform();
  const settings = await marketingSettings();
  const e = env();
  return (
    <>
      <PageHeader title="Marketing settings" subtitle="Sending speed and the footer that says who you are." />
      <MarketingTabs />
      {!e.SMTP_HOST ? (
        <Notice tone="warning" title="Email sending is not set up">
          Marketing email goes out through the same mail server as other emails. Set it in <Link href="/settings" className="underline">Settings</Link> (Email).
        </Notice>
      ) : null}
      <div className="max-w-2xl">
        <MarketingSettingsForm initial={settings} />
        <div className="mt-8 space-y-2 text-sm text-muted">
          <p className="font-medium text-ink">Every marketing email automatically</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>carries this footer, the company name and a one-click unsubscribe link (also offered by Gmail and other mail apps);</li>
            <li>skips anyone who unsubscribed or whose address bounced, even if they are in a campaign already queued;</li>
            <li>goes out at the speed above, so the mail server is not overwhelmed and messages are less likely to land in spam.</li>
          </ul>
          <p>Kenya&apos;s Data Protection Act covers direct marketing: use publicly listed business addresses, say who you are, and respect opt-outs.</p>
        </div>
      </div>
    </>
  );
}
