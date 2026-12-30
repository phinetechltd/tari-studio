"use client";

import { LoaderIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { callApi } from "@/components/landing/order-events";
import { CurrencyChoice } from "@/components/payments/currency-choice";
import { MpesaMark, PaystackMethods } from "@/components/payments/payment-marks";
import { StkStatus, type StkPhase } from "@/components/payments/stk-status";
import { formatMoney } from "@/lib/money";
import type { PayCurrency } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const PHONE_KEY = "tari-mpesa-phone";
const EMAIL_KEY = "tari-billing-email";

export type PayMethod = "MPESA" | "PAYSTACK";

export interface PayMethods {
  mpesa: boolean;
  paystack: boolean;
  /** Card payments in US dollars are switched on */
  usd?: boolean;
}

interface StartResult {
  kind: "checkout" | "stk";
  intentId: string;
  checkoutUrl?: string;
  status?: string;
  message?: string | null;
  simulated?: boolean;
}

interface PollResult {
  status: string;
  failureReason: string | null;
  receiptRef: string | null;
  amountCents: number;
}

function remember(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked */
  }
}

function recall(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/**
 * Pays for something with M-Pesa (an STK prompt on the phone, polled here until
 * Safaricom confirms) or with Paystack (card, M-Pesa or Apple Pay on Paystack's
 * own page, which sends the customer back to Billing). The server works out the
 * price; `amountCents` is only shown. When a platform admin switches the prompt
 * off, Paystack is the only choice and carries the M-PESA mark, since M-Pesa is
 * one of its options. Dollars are card only, so choosing USD hides M-Pesa.
 */
export function PayPanel({
  endpoint,
  body,
  amountCents,
  currency = "KES",
  onCurrency,
  methods: offered,
  defaultEmail,
  onPaid,
  cta,
}: {
  endpoint: string;
  body: Record<string, unknown>;
  /** In `currency`'s cents */
  amountCents: number;
  currency?: PayCurrency;
  /** Shows the KES / USD choice when dollars are switched on */
  onCurrency?: (c: PayCurrency) => void;
  methods: PayMethods;
  defaultEmail?: string | null;
  onPaid?: () => void;
  /** Button text before the amount, e.g. "Start Pro" */
  cta?: string;
}) {
  const usd = currency === "USD";
  const methods = { mpesa: offered.mpesa && !usd, paystack: offered.paystack };
  const [picked, setMethod] = useState<PayMethod>(offered.mpesa ? "MPESA" : "PAYSTACK");
  const method: PayMethod = usd ? "PAYSTACK" : picked;
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState(defaultEmail ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stk, setStk] = useState<{ intentId: string; phase: StkPhase; poll: PollResult | null; simulated: boolean } | null>(null);

  useEffect(() => {
    setPhone(recall(PHONE_KEY));
    setEmail((e) => e || recall(EMAIL_KEY));
  }, []);

  useEffect(() => {
    if (!stk || stk.phase !== "PROCESSING") return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const r = await callApi<PollResult>(`/api/billing/payments/${stk.intentId}`);
      if (!r.data) return;
      const phase: StkPhase = r.data.status === "SUCCEEDED" ? "SUCCEEDED" : r.data.status === "FAILED" ? "FAILED" : "PROCESSING";
      setStk((s) => (s ? { ...s, phase, poll: r.data! } : s));
      if (phase === "SUCCEEDED") onPaid?.();
    }, 3000);
    return () => clearInterval(t);
  }, [stk, onPaid]);

  if (!methods.mpesa && !methods.paystack) {
    return <p className="text-sm text-muted">Payments are not set up on this deployment yet.</p>;
  }

  const pay = async () => {
    setBusy(true);
    setError(null);
    const r = await callApi<StartResult>(endpoint, {
      method: "POST",
      body: JSON.stringify({ ...body, currency, method, phone: method === "MPESA" ? phone : undefined, email: method === "PAYSTACK" ? email : undefined }),
    });
    if (r.error || !r.data) {
      setBusy(false);
      setError(r.error ?? "Something went wrong.");
      return;
    }
    if (r.data.kind === "checkout" && r.data.checkoutUrl) {
      remember(EMAIL_KEY, email);
      window.location.assign(r.data.checkoutUrl);
      return; // leaving the page; keep the button busy
    }
    setBusy(false);
    remember(PHONE_KEY, phone);
    setStk({
      intentId: r.data.intentId,
      phase: r.data.status === "FAILED" ? "FAILED" : "PROCESSING",
      poll: null,
      simulated: Boolean(r.data.simulated),
    });
  };

  if (stk) {
    return (
      <StkStatus
        phase={stk.phase}
        amountCents={amountCents}
        failureReason={stk.poll?.failureReason}
        receiptRef={stk.poll?.receiptRef}
        simulated={stk.simulated}
        phoneLast3={phone.replace(/\D/g, "").slice(-3)}
        onRetry={() => setStk(null)}
      />
    );
  }

  const both = methods.mpesa && methods.paystack;
  const paystackOnly = !methods.mpesa && methods.paystack;
  const choice = (id: PayMethod) =>
    cn("flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-colors", method === id ? "border-primary/70 bg-primary/10" : "border-line hover:border-wash/25");
  return (
    <div className="space-y-3">
      {offered.usd && onCurrency ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted">Pay in</span>
          <CurrencyChoice currency={currency} onChange={onCurrency} />
        </div>
      ) : null}

      {both && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How to pay">
          <button type="button" role="radio" aria-checked={method === "MPESA"} onClick={() => setMethod("MPESA")} className={choice("MPESA")}>
            <MpesaMark height={16} />
            <span className="block text-sm font-medium text-ink">M-Pesa prompt</span>
            <span className="block text-[11px] leading-snug text-muted">Straight to your phone; enter your PIN</span>
          </button>
          <button type="button" role="radio" aria-checked={method === "PAYSTACK"} onClick={() => setMethod("PAYSTACK")} className={choice("PAYSTACK")}>
            <span className="block text-sm font-medium text-ink">Paystack</span>
            <PaystackMethods compact />
          </button>
        </div>
      )}

      {paystackOnly && (
        <div className="rounded-xl border border-line bg-wash/[0.03] p-3">
          <p className="text-sm font-medium text-ink">{usd ? "Pay by card or Apple Pay" : "Pay by M-Pesa, card or Apple Pay"}</p>
          {usd ? <p className="mt-1 text-xs text-muted">Charged in US dollars through Paystack. Your bank may add its own fees.</p> : <PaystackMethods className="mt-1.5" />}
        </div>
      )}

      {method === "MPESA" ? (
        <div>
          <label className="label flex items-center gap-2" htmlFor="pay-phone">
            {!both && <MpesaMark height={14} />} M-Pesa phone number
          </label>
          <input
            id="pay-phone"
            className="input"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0712 345 678"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
      ) : (
        <div>
          <label className="label" htmlFor="pay-email">Email for the receipt</label>
          <input
            id="pay-email"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@business.co.ke"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-muted">{usd ? "You pay" : "You choose M-Pesa, card or Apple Pay"} on Paystack&apos;s secure page, then come straight back.</p>
        </div>
      )}

      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <button
        type="button"
        className="btn-primary w-full"
        disabled={busy || (method === "MPESA" ? phone.trim().length < 9 : !email.includes("@"))}
        onClick={() => void pay()}
      >
        {busy && <LoaderIcon className="h-4 w-4 animate-spin" />}
        {cta ? `${cta} · ` : "Pay "}
        {formatMoney(amountCents, currency)}
        {method === "MPESA" ? " with M-Pesa" : usd ? " by card" : paystackOnly ? " · M-Pesa or card" : " with Paystack"}
      </button>
    </div>
  );
}
