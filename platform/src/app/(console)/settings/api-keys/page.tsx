import type { Metadata } from "next";
import Link from "next/link";

import { Hint } from "@/components/hints/hint";
import { PageHeader } from "@/components/ui";
import { apiBaseUrl, listApiKeys } from "@/lib/api-keys";
import { PRODUCT_NAME } from "@/lib/brand";
import { can } from "@/lib/rbac";
import { requirePermission } from "@/lib/session";

import { ApiKeysPanel } from "./api-keys-panel";

export const metadata: Metadata = { title: "API & AI access" };
export const dynamic = "force-dynamic";

/**
 * Settings → API & AI access: make and revoke API keys, and copy the settings
 * that connect an AI assistant (through the MCP server) or a program (through
 * the REST API) to this team. The guide at /docs/connect-ai-tools explains the
 * same for people who have never done it.
 */
export default async function ApiKeysPage() {
  const { principal } = await requirePermission("org:read");
  const allInOrg = can(principal, "member:read");
  const keys = await listApiKeys(principal, { allInOrg });

  return (
    <>
      <PageHeader
        title="API & AI access"
        subtitle={`Let an AI assistant or your own software use ${PRODUCT_NAME} as you.`}
        actions={
          <Link href="/docs/connect-ai-tools" className="btn-quiet">
            Read the guide
          </Link>
        }
      />
      <Hint id="api-keys.intro" title="A key acts as you, inside this team">
        Anything made with a key can do what your role allows (or only read, if you choose). It can never connect
        social accounts, approve content or manage people, because those need two-factor sign-in. Treat a key like a
        password: paste it into the tool, never into a chat or an email, and revoke it if it leaks.
      </Hint>
      <ApiKeysPanel initialKeys={keys} allInOrg={allInOrg} baseUrl={apiBaseUrl()} productName={PRODUCT_NAME} canGenerate={can(principal, "ai:generate")} />
    </>
  );
}
