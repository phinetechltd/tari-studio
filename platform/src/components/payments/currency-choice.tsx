"use client";

import { useEffect, useState } from "react";

import type { PayCurrency } from "@/lib/pricing";
import { cn } from "@/lib/utils";

const KEY = "tari-pay-currency";

/** Shillings unless this device chose dollars before, or its clock is set to a place in the Americas. */
function preferred(): PayCurrency {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "USD" || saved === "KES") return saved;
  } catch {
    /* storage blocked */
  }
  try {
    return /^(America|US)\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "") ? "USD" : "KES";
  } catch {
    return "KES";
  }
}

/**
 * The currency prices are shown and charged in. Always KES until a platform
 * admin switches dollars on (`usd`), so nobody sees a price they cannot pay.
 */
export function usePayCurrency(usd: boolean, start?: PayCurrency | null): [PayCurrency, (c: PayCurrency) => void] {
  const [currency, setCurrency] = useState<PayCurrency>(usd && start ? start : "KES");
  useEffect(() => {
    setCurrency(!usd ? "KES" : (start ?? preferred()));
  }, [usd, start]);
  const choose = (c: PayCurrency) => {
    setCurrency(c);
    try {
      window.localStorage.setItem(KEY, c);
    } catch {
      /* storage blocked */
    }
  };
  return [usd ? currency : "KES", choose];
}

export function CurrencyChoice({ currency, onChange }: { currency: PayCurrency; onChange: (c: PayCurrency) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-wash/10 bg-wash/[0.04] p-1" role="radiogroup" aria-label="Currency">
      {(["KES", "USD"] as const).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={currency === c}
          onClick={() => onChange(c)}
          className={cn(
            "min-h-[38px] rounded-full px-4 text-sm font-medium transition-colors",
            currency === c ? "bg-white text-black" : "text-ink/70 hover:text-ink",
          )}
        >
          {c}
        </button>
      ))}
    </div>
  );
}
