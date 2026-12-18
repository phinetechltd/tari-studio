import Link from "next/link";

import type { LegalDoc } from "@/lib/legal-docs";
import { LEGAL_UPDATED } from "@/lib/legal-docs";
import { OPERATOR_ADDRESS, OPERATOR_NAME, OPERATOR_REG_NO, SUPPORT_EMAIL, SUPPORT_PHONE } from "@/lib/brand";

import { LegalPage, Section } from "./legal-page";

/** Every policy page, so each one links to the others. */
export const LEGAL_LINKS = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/refunds", label: "Refund and Cancellation Policy" },
  { href: "/acceptable-use", label: "Acceptable Use and Responsible AI" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/cookies", label: "Cookie Policy" },
] as const;

/** Renders a policy from src/lib/legal-docs.ts: contents, numbered sections, the seller's details. */
export function LegalDocPage({ doc, path }: { doc: LegalDoc; path: string }) {
  return (
    <LegalPage title={doc.title} updated={LEGAL_UPDATED}>
      <p className="text-base text-ink">{doc.lead}</p>
      <nav aria-label="On this page" className="rounded-2xl border border-line p-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">On this page</p>
        <ol className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {doc.sections.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="!no-underline hover:!underline">
                {i + 1}. {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      {doc.sections.map((s, i) => (
        <div key={s.id} id={s.id} className="scroll-mt-24">
          <Section title={`${i + 1}. ${s.title}`}>
            {s.body.map((b, j) =>
              Array.isArray(b) ? (
                <ul key={j}>
                  {b.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              ) : (
                <p key={j}>{b}</p>
              ),
            )}
          </Section>
        </div>
      ))}
      <div className="border-t border-line pt-6 text-sm text-muted">
        <p>
          {OPERATOR_NAME} · Registration No. {OPERATOR_REG_NO} · {OPERATOR_ADDRESS} · <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> · {SUPPORT_PHONE}
        </p>
        <p className="mt-3">
          Related:{" "}
          {LEGAL_LINKS.filter((l) => l.href !== path).map((l, i) => (
            <span key={l.href}>
              {i > 0 ? " · " : ""}
              <Link href={l.href}>{l.label}</Link>
            </span>
          ))}
        </p>
      </div>
    </LegalPage>
  );
}
