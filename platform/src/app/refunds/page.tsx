import type { Metadata } from "next";

import { LegalDocPage } from "@/components/legal/legal-doc";
import { PRODUCT_NAME } from "@/lib/brand";
import { REFUNDS } from "@/lib/legal-docs";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Refund and Cancellation Policy",
  description: REFUNDS.lead,
  path: "/refunds",
  siteName: PRODUCT_NAME,
});
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc={REFUNDS} path="/refunds" />;
}
