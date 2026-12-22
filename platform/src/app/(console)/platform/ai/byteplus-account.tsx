"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import { cn } from "@/lib/utils";

interface Pack {
  id: string;
  name: string;
  product: string;
  total: number;
  available: number;
  unit: string;
  status: string;
  expiresAt: string | null;
}

export interface BytePlusAccountView {
  syncedAt: string;
  currency: string;
  availableUsd: number;
  cashUsd: number;
  frozenUsd: number;
  arrearsUsd: number;
  packs: Pack[];
  adjustedUsd: number;
  error: string | null;
}

const usd = (n: number) => `US$${n.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Nairobi" });

/**
 * The BytePlus account as BytePlus itself reports it (billing API): what can be spent, token packs,
 * and when it was last read. "Sync now" reads it again and brings the BytePlus balance here to it.
 */
export function BytePlusAccount({ configured, snapshot }: { configured: boolean; snapshot: BytePlusAccountView | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const sync = async () => {
    setPending(true);
    setNote(null);
    const r = await callApi<BytePlusAccountView>("/api/platform/ai/byteplus-billing", "POST", {});
    setPending(false);
    if (!r.ok) return setNote({ ok: false, text: r.error?.message ?? "Not synced." });
    const s = r.data!;
    if (s.error) return setNote({ ok: false, text: s.error });
    setNote({ ok: true, text: Math.abs(s.adjustedUsd) >= 0.01 ? `Synced. The balance here moved by ${s.adjustedUsd > 0 ? "+" : ""}${usd(s.adjustedUsd)} to match BytePlus.` : "Synced. The balance here already matched BytePlus." });
    router.refresh();
  };

  return (
    <section className="card mt-6 p-5" aria-labelledby="bp-account">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bp-account" className="font-semibold">
            BytePlus account
          </h2>
          <p className="mt-1 text-sm text-muted">
            {configured
              ? snapshot
                ? `Read from BytePlus ${when(snapshot.syncedAt)}; kept in sync every 30 minutes.`
                : "Not read yet. Sync now to bring the balance here in line with BytePlus."
              : "Add a read-only billing access key to keep this balance in sync with BytePlus automatically."}
          </p>
        </div>
        {configured ? (
          <button type="button" onClick={sync} disabled={pending} className="btn-quiet inline-flex items-center gap-1.5">
            <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} /> {pending ? "Syncing…" : "Sync now"}
          </button>
        ) : null}
      </div>

      {configured && snapshot && !snapshot.error ? (
        <>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <dt className="text-xs text-muted">Available to spend</dt>
              <dd className="text-lg font-semibold">{usd(snapshot.availableUsd)}</dd>
            </div>
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <dt className="text-xs text-muted">Cash balance</dt>
              <dd className="text-lg font-semibold">{usd(snapshot.cashUsd)}</dd>
            </div>
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <dt className="text-xs text-muted">Held for running jobs</dt>
              <dd className="text-lg font-semibold">{usd(snapshot.frozenUsd)}</dd>
            </div>
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <dt className="text-xs text-muted">Owed</dt>
              <dd className={cn("text-lg font-semibold", snapshot.arrearsUsd > 0 && "text-red-300")}>{usd(snapshot.arrearsUsd)}</dd>
            </div>
          </dl>
          {snapshot.packs.length ? (
            <ul className="mt-3 grid gap-1 text-sm">
              {snapshot.packs.map((p) => (
                <li key={p.id || p.name} className="flex flex-wrap justify-between gap-2 rounded-lg bg-black/20 px-3 py-1.5">
                  <span>
                    {p.name}
                    {p.status && p.status !== "Effective" ? <span className="ml-2 text-xs text-muted">({p.status})</span> : null}
                  </span>
                  <span className="text-muted">
                    {p.available.toLocaleString("en-KE")} of {p.total.toLocaleString("en-KE")} {p.unit} left
                    {p.expiresAt ? ` · until ${new Date(p.expiresAt).toLocaleDateString("en-KE", { dateStyle: "medium" })}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">No token packs on the account.</p>
          )}
        </>
      ) : null}
      {configured && snapshot?.error ? <p className="mt-3 text-sm text-red-300">Last sync failed: {snapshot.error}</p> : null}
      {note ? <p className={cn("mt-3 text-sm", note.ok ? "text-emerald-300" : "text-red-300")}>{note.text}</p> : null}

      <details className="mt-4 text-sm text-muted">
        <summary className="cursor-pointer select-none">How to add funds or tokens</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            <strong>Add funds:</strong> BytePlus console → Billing → Top up. Seedance 2.5/2.6 can only be switched on while the balance is above US$30 (or with a savings plan or token pack).
          </li>
          <li>
            <strong>Or buy a token pack:</strong> ModelArk → the model&apos;s page → Purchase a resource pack. Packs show here with what is left.
          </li>
          <li>
            Press <strong>Sync now</strong> (or wait up to 30 minutes): the balance here follows BytePlus.
          </li>
          {!configured ? (
            <li>
              For automatic sync, create a read-only billing access key (Identity and Access Management → your user → API access keys) and add it in{" "}
              <Link href="/settings#deployment" className="underline">
                Settings → Deployment keys
              </Link>
              .
            </li>
          ) : null}
        </ol>
      </details>
    </section>
  );
}
