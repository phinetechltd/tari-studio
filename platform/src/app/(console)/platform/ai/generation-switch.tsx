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
  fallback,
}: {
  current: GenerationPlatform;
  /** Whether a request the chosen platform can't take goes to the other one */
  fallback: boolean;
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

  const setFallback = async (on: boolean) => {
    if (pending) return;
    setPending(current);
    setNote(null);
    const r = await callApi("/api/platform/settings", "PUT", { changes: { GENERATION_FALLBACK: on ? "on" : "off" } });
    setPending(null);
    if (!r.ok) return setNote({ ok: false, text: r.error?.message ?? "Not saved." });
    setNote({ ok: true, text: on ? "Saved. When the chosen platform can't take a request, the other one makes it." : "Saved. Only the chosen platform is used." });
    router.refresh();
  };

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
      {current !== "simulator" ? (
        <label className="mt-4 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={fallback} disabled={Boolean(pending)} onChange={(ev) => setFallback(ev.target.checked)} />
          <span>
            <span className="font-medium">Use the other platform when needed</span>
            <span className="block text-muted">
              {keys.higgsfield && keys.byteplus
                ? `If ${current === "byteplus" ? "BytePlus" : "Higgsfield"} can't take a request (no credits, a model not switched on, a usage cap, busy, or a kind it doesn't make), ${current === "byteplus" ? "Higgsfield" : "BytePlus"} makes it instead.`
                : "Needs both platforms' keys saved."}
            </span>
          </span>
        </label>
      ) : null}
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
