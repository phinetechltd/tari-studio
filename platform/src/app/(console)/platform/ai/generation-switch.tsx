"use client";

import { Check, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import { cn } from "@/lib/utils";

export type GenerationPlatform = "higgsfield" | "byteplus" | "simulator";

interface Option {
  id: GenerationPlatform;
  name: string;
  detail: string;
  keySet: boolean;
}

/**
 * Which service renders the Studio's pictures and videos. One click switches every new render;
 * renders already running finish where they started. Keys stay in Settings → Deployment keys.
 */
export function GenerationSwitch({
  current,
  keys,
  showSimulator,
  bytePlusModels,
}: {
  current: GenerationPlatform;
  keys: { higgsfield: boolean; byteplus: boolean };
  showSimulator: boolean;
  bytePlusModels: { image: string; video: string };
}) {
  const router = useRouter();
  const [pending, setPending] = useState<GenerationPlatform | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const options: Option[] = [
    { id: "higgsfield", name: "Higgsfield", detail: "Soul, Seedance, Kling, Wan and the other catalogue models.", keySet: keys.higgsfield },
    { id: "byteplus", name: "BytePlus ModelArk", detail: `Seedream pictures (${bytePlusModels.image}) and Seedance video (${bytePlusModels.video}).`, keySet: keys.byteplus },
    ...(showSimulator ? [{ id: "simulator" as const, name: "Simulator", detail: "Sample media, for development only.", keySet: true }] : []),
  ];

  const choose = async (id: GenerationPlatform) => {
    if (id === current || pending) return;
    setPending(id);
    setNote(null);
    const r = await callApi("/api/platform/settings", "PUT", { changes: { GENERATION_PROVIDER: id } });
    setPending(null);
    if (!r.ok) return setNote({ ok: false, text: r.error?.message ?? "Not switched." });
    setNote({ ok: true, text: "Switched. New renders use it within 10 seconds; running ones finish where they started." });
    router.refresh();
  };

  return (
    <section className="card mt-6 p-5" aria-labelledby="gen-platform">
      <h2 id="gen-platform" className="font-semibold">
        Image &amp; video platform
      </h2>
      <p className="mt-1 text-sm text-muted">Every new picture and video in the Studio is made on the platform chosen here.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Image and video platform">
        {options.map((o) => {
          const on = o.id === current;
          const blocked = !o.keySet && !on;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={blocked || Boolean(pending)}
              onClick={() => choose(o.id)}
              className={cn(
                "rounded-xl border p-4 text-left transition",
                on ? "border-primary/60 bg-primary/10" : "border-wash/[0.1] hover:border-wash/[0.25]",
                blocked && "cursor-not-allowed opacity-60",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{o.name}</span>
                {on ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <Check className="h-3.5 w-3.5" /> In use
                  </span>
                ) : pending === o.id ? (
                  <span className="text-xs text-muted">Switching…</span>
                ) : null}
              </span>
              <span className="mt-1 block text-sm text-muted">{o.detail}</span>
              {!o.keySet ? (
                <span className="mt-2 inline-flex items-center gap-1 text-xs text-amber-300">
                  <KeyRound className="h-3.5 w-3.5" /> Key not set
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {note ? <p className={cn("mt-3 text-sm", note.ok ? "text-emerald-300" : "text-red-300")}>{note.text}</p> : null}
      {!keys.higgsfield || !keys.byteplus ? (
        <p className="mt-3 text-sm text-muted">
          Add a missing key in{" "}
          <Link href="/settings#deployment" className="underline">
            Settings → Deployment keys
          </Link>
          , under Image &amp; video.
        </p>
      ) : null}
    </section>
  );
}
