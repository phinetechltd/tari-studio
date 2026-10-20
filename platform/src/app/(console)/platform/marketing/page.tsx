import { Send, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { Pagination } from "@/components/pagination";
import { Badge, EmptyState, PageHeader, StatCard, TableWrap, formatDateTime } from "@/components/ui";
import { CAMPAIGN_STATUS } from "@/lib/marketing-labels";
import { pageRequest } from "@/lib/pagination";
import { requirePlatform } from "@/lib/session";
import { listCampaigns, sentLastDays } from "@/server/marketing-campaigns";
import { contactCounts } from "@/server/marketing-contacts";

export const metadata: Metadata = { title: "Marketing" };
export const dynamic = "force-dynamic";

/** Platform admin -> Marketing: email the businesses on the contact list, in bulk or one at a time. */
export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requirePlatform();
  const { page } = await searchParams;
  const [counts, sent30, listing] = await Promise.all([contactCounts(), sentLastDays(30), listCampaigns(pageRequest(page))]);
  const campaigns = listing.items;

  return (
    <>
      <PageHeader
        title="Marketing"
        subtitle="Email the businesses on your contact list in the company design: a campaign to many, or one email to one."
        actions={
          <>
            <Link href="/platform/marketing/contacts" className="btn-quiet">
              <Upload className="h-4 w-4" /> Import contacts
            </Link>
            <Link href="/platform/marketing/send" className="btn-primary">
              <Send className="h-4 w-4" /> Send an email
            </Link>
          </>
        }
      />
      <MarketingTabs />

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Contacts" value={counts.all.toLocaleString("en-KE")} href="/platform/marketing/contacts" />
        <StatCard label="Can be emailed" value={counts.emailable.toLocaleString("en-KE")} hint={counts.noEmail ? `${counts.noEmail} without an email yet` : undefined} />
        <StatCard label="Unsubscribed or bounced" value={(counts.unsubscribed + counts.bounced).toLocaleString("en-KE")} />
        <StatCard label="Emails sent, last 30 days" value={sent30.toLocaleString("en-KE")} />
      </div>

      {campaigns.length === 0 ? (
        <EmptyState
          title="No emails sent yet"
          action={
            <Link href="/platform/marketing/send" className="btn-primary">
              Send your first email
            </Link>
          }
        >
          Import your contacts, pick one of the ready templates, send yourself a test, then send.
        </EmptyState>
      ) : (
        <TableWrap>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Progress</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => {
                const done = c.sent + c.failed + c.skipped;
                const s = CAMPAIGN_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const };
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <Link href={`/platform/marketing/campaigns/${c.id}`} className="font-medium text-ink hover:text-primary">
                        {c.name}
                      </Link>
                      <p className="text-xs text-muted">{c.kind === "SINGLE" ? "One email" : `${c.total.toLocaleString("en-KE")} recipients`}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <div className="mb-1 h-1.5 w-32 overflow-hidden rounded-full bg-wash/[0.08]" aria-hidden>
                        <div className="h-full bg-primary" style={{ width: `${c.total ? Math.round((done / c.total) * 100) : 0}%` }} />
                      </div>
                      {c.sent} sent{c.failed ? ` · ${c.failed} failed` : ""}
                      {c.skipped ? ` · ${c.skipped} skipped` : ""}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{formatDateTime(c.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Pagination page={listing.page} pages={listing.pages} total={listing.total} pageSize={listing.pageSize} basePath="/platform/marketing" noun={["email", "emails"]} />
    </>
  );
}
