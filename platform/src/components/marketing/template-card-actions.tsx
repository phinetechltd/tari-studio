"use client";

import { Copy, LoaderIcon, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";

/** Use, edit or copy a template from its card. */
export function TemplateCardActions({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const duplicate = async () => {
    setBusy(true);
    const r = await callApi<{ template: { id: string } }>(`/api/platform/marketing/templates/${id}`, "POST", { action: "duplicate" });
    setBusy(false);
    if (r.ok && r.data) router.push(`/platform/marketing/templates/${r.data.template.id}`);
    else setError(r.error?.message ?? "Could not copy it.");
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/platform/marketing/send?template=${id}`} className="btn-primary min-h-[36px] px-3 text-sm">
        <Send className="h-4 w-4" /> Use
      </Link>
      <Link href={`/platform/marketing/templates/${id}`} className="btn-quiet min-h-[36px] px-3 text-sm">
        Edit
      </Link>
      <button type="button" className="btn-ghost min-h-[36px] px-3 text-sm" disabled={busy} onClick={() => void duplicate()} title={`Copy ${name}`}>
        {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />} Copy
      </button>
      {error && <p className="w-full text-xs text-danger">{error}</p>}
    </div>
  );
}
