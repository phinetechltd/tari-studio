import { Clapperboard, Sparkles } from "lucide-react";

import { AFRICAN_MODEL_CARDS, CLIENT_CASE } from "@/lib/showcase";

import { SunDisc } from "./afro-art";
import { LazyVideo } from "./lazy-video";

/**
 * The hero's ad: the Tari launch ad, made with AK1 (African Kontent 1), playing
 * in a frame, with the two African Kontent models introduced beside it.
 */
export function AkHeroAd() {
  const [ad] = CLIENT_CASE.media;
  const [ak1, ak2] = AFRICAN_MODEL_CARDS;
  return (
    <div className="relative mx-auto flex h-full w-full max-w-[640px] items-center justify-center">
      <SunDisc className="spin-slow pointer-events-none absolute left-1/2 top-1/2 h-[92%] w-[92%] -translate-x-1/2 -translate-y-1/2 opacity-40" />

      <figure className="relative w-full">
        <div className="overflow-hidden rounded-[1.75rem] border-2 border-primary/50 bg-black shadow-[0_40px_120px_-30px_rgba(245,166,35,0.6)]">
          <LazyVideo src={ad.src} poster={ad.poster} label={`${CLIENT_CASE.client} launch ad, made with ${CLIENT_CASE.model}`} className="aspect-video w-full" eager />
        </div>
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur">
          <Clapperboard className="h-3.5 w-3.5 text-primary" /> Made with {ak1.key}
        </span>
        <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-white/80">
          <span>
            <span className="font-semibold text-white">{CLIENT_CASE.client}</span> · {ad.title}
          </span>
          <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-xs text-primary">{CLIENT_CASE.model}</span>
        </figcaption>
        {/* The two African Kontent models, side by side under the ad. */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <a href="#ak" className="glass block rounded-2xl p-3 text-left hover:border-primary/50">
            <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
              {ak1.key} · {ak1.name}
            </p>
            <p className="mt-1 text-xs text-white/80">{ak1.style}</p>
          </a>
          <a href="#ak" className="glass block rounded-2xl p-3 text-left hover:border-primary/50">
            <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#F08A5E]">
              <Sparkles className="h-3 w-3" /> {ak2.key} · {ak2.name}
            </p>
            <p className="mt-1 text-xs text-white/80">{ak2.style}</p>
          </a>
        </div>
      </figure>

    </div>
  );
}
