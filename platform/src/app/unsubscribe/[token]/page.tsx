import type { Metadata } from "next";
import Link from "next/link";

import { BrandLogo } from "@/components/brand-logo";
import { UnsubscribeButton } from "@/components/marketing/unsubscribe-button";
import { PRODUCT_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { contactForToken } from "@/server/marketing-campaigns";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Where the unsubscribe link in every marketing email leads. One button; no sign-in. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const contact = await contactForToken(token);

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-12">
      <div className="card w-full max-w-md p-6 text-center sm:p-8">
        <Link href="/" className="mx-auto mb-6 inline-block" aria-label={`${PRODUCT_NAME} home`}>
          <BrandLogo tone="afro" height={30} />
        </Link>
        {!contact ? (
          <>
            <h1 className="text-xl font-semibold text-ink">This link is not valid</h1>
            <p className="mt-2 text-sm text-muted">
              It may be incomplete. Reply to the email or write to <a href={`mailto:${SUPPORT_EMAIL}?subject=Unsubscribe`} className="text-primary underline">{SUPPORT_EMAIL}</a> and we will stop emailing you.
            </p>
          </>
        ) : contact.unsubscribed ? (
          <>
            <h1 className="text-xl font-semibold text-ink">You are unsubscribed</h1>
            <p className="mt-2 text-sm text-muted">{contact.email ?? contact.company} will not get marketing emails from {PRODUCT_NAME} again.</p>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-ink">Stop marketing emails?</h1>
            <p className="mt-2 text-sm text-muted">
              {contact.email ? <strong className="text-ink">{contact.email}</strong> : contact.company} will no longer get marketing emails from {PRODUCT_NAME}.
            </p>
            <UnsubscribeButton token={token} />
          </>
        )}
      </div>
    </main>
  );
}
