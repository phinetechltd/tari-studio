import type { Metadata } from "next";

import { LegalDocPage } from "@/components/legal/legal-doc";
import { PRODUCT_NAME } from "@/lib/brand";
import { ACCEPTABLE_USE } from "@/lib/legal-docs";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Acceptable Use and Responsible AI Policy",
  description: ACCEPTABLE_USE.lead,
  path: "/acceptable-use",
  siteName: PRODUCT_NAME,
});
export const dynamic = "force-static";

export default function Page() {
  return <LegalDocPage doc={ACCEPTABLE_USE} path="/acceptable-use" />;
}
