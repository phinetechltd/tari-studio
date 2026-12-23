/* eslint-disable @next/next/no-img-element -- static pictures from public/, lazy-loaded */
import Link from "next/link";
import { BookOpen, Users } from "lucide-react";

import { PRODUCT_NAME } from "@/lib/brand";
import { FEATURED_STORY } from "@/lib/showcase";

import { Reveal } from "./reveal";

/**
 * The landing page's storybook: one story made with the Studio, its two editions (realistic
 * stills and comic panels) and its cast. Everything shown was made with the Studio.
 */
export function StorybookEditions() {
  const s = FEATURED_STORY;
  return (
    <div className="mx-auto grid max-w-[1400px] gap-6 px-4 sm:px-6 lg:grid-cols-[1fr_1fr_1.1fr]">
      {s.editions.map((e, i) => (
        <Reveal key={e.key} delay={i * 80}>
          <figure className="group overflow-hidden rounded-3xl border border-primary/25 bg-wash/5 shadow-[0_30px_90px_-40px_rgba(245,166,35,0.5)]">
            <div className="overflow-hidden">
              <img src={e.cover} alt={`${s.title}, ${e.label.toLowerCase()} cover`} className="aspect-[3/4] w-full object-cover transition duration-700 group-hover:scale-[1.03]" loading="lazy" />
            </div>
            <figcaption className="p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">{e.label}</p>
              <p className="mt-1 text-sm text-muted">{e.note}</p>
            </figcaption>
          </figure>
        </Reveal>
      ))}
      <Reveal delay={160}>
        <div className="flex h-full flex-col justify-center rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/10 via-transparent to-primary/5 p-6 sm:p-8">
          <BookOpen className="h-8 w-8 text-primary" aria-hidden />
          <h3 className="mt-4 font-display text-2xl font-extrabold leading-tight sm:text-3xl">{s.title}</h3>
          <p className="mt-1 text-sm font-semibold text-primary">By {s.by}, made with {PRODUCT_NAME}</p>
          <p className="mt-4 text-muted">{s.logline}</p>
          <ul className="mt-5 space-y-2 text-sm">
            <li>Write the story once: characters, setting and every scene.</li>
            <li>Draw the scenes as realistic stills or as comic panels.</li>
            <li>Download it as a storyboard, a comic book or a script, then turn each scene into a clip.</li>
          </ul>
          <Link href="/signup" className="btn-primary mt-6 self-start">
            Write your story
          </Link>
        </div>
      </Reveal>
    </div>
  );
}

export function StoryCast() {
  const s = FEATURED_STORY;
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
        <Users className="h-4 w-4" aria-hidden /> Meet the cast
      </p>
      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {s.cast.map((c, i) => (
          <li key={c.name}>
            <Reveal delay={i * 50}>
              <figure className="group h-full overflow-hidden rounded-2xl border border-primary/20 bg-wash/5">
                <div className="overflow-hidden">
                  <img src={c.picture} alt={`${c.name}, ${c.role.toLowerCase()}`} className="aspect-[3/4] w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
                </div>
                <figcaption className="p-3">
                  <p className="font-display text-base font-bold leading-tight">
                    {c.name} <span className="text-xs font-semibold uppercase tracking-wider text-primary">· {c.role}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted">{c.about}</p>
                </figcaption>
              </figure>
            </Reveal>
          </li>
        ))}
      </ul>
    </div>
  );
}
