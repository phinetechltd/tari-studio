import type { Metadata } from "next";

import { ContactsBoard } from "@/components/marketing/contacts-board";
import { MarketingTabs } from "@/components/marketing/marketing-tabs";
import { PageHeader } from "@/components/ui";
import { requirePlatform } from "@/lib/session";
import { listContacts } from "@/server/marketing-contacts";

export const metadata: Metadata = { title: "Marketing contacts" };
export const dynamic = "force-dynamic";

/** Platform admin -> Marketing -> Contacts: the businesses on the list, with Excel import and export. */
export default async function MarketingContactsPage() {
  await requirePlatform();
  const initial = await listContacts({}, 1, 50);
  return (
    <>
      <PageHeader title="Marketing contacts" subtitle="Businesses you email. Import them from Excel, add them by hand, export them back, and email one, a selection or a whole group." />
      <MarketingTabs />
      <ContactsBoard initial={JSON.parse(JSON.stringify(initial))} />
    </>
  );
}
