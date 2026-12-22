import { CreditCard } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The M-PESA logo (public/brand/mpesa.png), on the white badge payment marks sit on.
 * Server-safe, so landing pages, the order page and the console all show the same mark.
 */
export function MpesaMark({ height = 20, className }: { height?: number; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-md bg-white px-1.5 py-0.5 ring-1 ring-black/5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/mpesa.png" alt="M-PESA" width={Math.round((height * 370) / 135)} height={height} style={{ height, width: "auto" }} className="block" />
    </span>
  );
}

/**
 * What Paystack's page offers, with the M-PESA mark first: shown on the Paystack choice,
 * and on its own when the M-Pesa phone prompt is switched off.
 */
export function PaystackMethods({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-muted", compact ? "text-[11px]" : "text-xs", className)}>
      <MpesaMark height={compact ? 12 : 14} />
      <span className="inline-flex items-center gap-1">
        <CreditCard className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden /> card or Apple Pay
      </span>
      <span>· via Paystack</span>
    </span>
  );
}

/** "Pay with [M-PESA] or card": for the landing page, pricing and the footer. */
export function AcceptedPayments({ className, label = "Pay with" }: { className?: string; label?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2 text-sm text-muted", className)}>
      <span>{label}</span>
      <MpesaMark height={18} />
      <span>or</span>
      <span className="inline-flex items-center gap-1 rounded-md border border-wash/15 px-2 py-0.5 text-ink/90">
        <CreditCard className="h-3.5 w-3.5" aria-hidden /> card
      </span>
    </span>
  );
}
