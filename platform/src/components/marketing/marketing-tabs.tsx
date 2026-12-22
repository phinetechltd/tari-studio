"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/platform/marketing", label: "Campaigns" },
  { href: "/platform/marketing/contacts", label: "Contacts" },
  { href: "/platform/marketing/templates", label: "Templates" },
  { href: "/platform/marketing/send", label: "Send an email" },
  { href: "/platform/marketing/settings", label: "Settings" },
];

/** The Marketing section's tabs (Platform admin -> Marketing). */
export function MarketingTabs() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/platform/marketing" ? pathname === href || pathname.startsWith("/platform/marketing/campaigns") : pathname.startsWith(href));
  return (
    <nav aria-label="Marketing" className="-mt-2 mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active(t.href) ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors", active(t.href) ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
