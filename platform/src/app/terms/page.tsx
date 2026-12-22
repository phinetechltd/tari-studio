import type { Metadata } from "next";

import { LegalDocPage } from "@/components/legal/legal-doc";
import { PRODUCT_NAME } from "@/lib/brand";
import { TERMS } from "@/lib/legal-docs";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Service",
  description: TERMS.lead,
  path: "/terms",
  siteName: PRODUCT_NAME,
});
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc={TERMS} path="/terms" />;
}
