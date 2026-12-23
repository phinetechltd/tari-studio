"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import {
  AUDIENCES,
  CHRONOLOGY,
  ENDINGS,
  GENRES,
  NARRATION,
  STORY_FORMATS,
  STRUCTURES,
  TECHNIQUES,
  type Craft,
  type StoryControls,
} from "@/lib/narrative";
import { LANGUAGES } from "@/lib/prompt-recipes";

const DIALS: Array<{ key: keyof Pick<StoryControls, "pacing" | "emotion" | "comedy" | "suspense" | "complexity" | "dialogue">; label: string; low: string; high: string }> = [
  { key: "pacing", label: "Pacing", low: "Slow burn", high: "Fast" },
  { key: "emotion", label: "Emotional intensity", low: "Light", high: "Deep" },
  { key: "comedy", label: "Comedy", low: "Serious", high: "Laugh-out-loud" },
  { key: "suspense", label: "Suspense", low: "Calm", high: "Edge of the seat" },
  { key: "complexity", label: "Complexity", low: "Simple", high: "Layered" },
  { key: "dialogue", label: "Dialogue", low: "Mostly visual", high: "Talk-heavy" },
];

const pill = (on: boolean) =>
  `min-h-[36px] rounded-full border px-3 text-sm transition-colors ${on ? "border-primary bg-primary/15 text-ink" : "border-line text-muted hover:text-ink"}`;

function Chips({ list, picked, max, onChange, label }: { list: readonly Craft[]; picked: string[]; max: number; onChange: (next: string[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {list.map((g) => {
        const on = picked.includes(g.key);
        const n = picked.indexOf(g.key);
        return (
          <button
            key={g.key}
            type="button"
            title={g.summary}
            aria-label={on && max > 1 ? `${g.label} (${n + 1})` : g.label}
            aria-pressed={on}
            className={pill(on)}
            onClick={() => onChange(on ? picked.filter((k) => k !== g.key) : picked.length < max ? [...picked, g.key] : picked)}
          >
            {on && max > 1 ? <span className="mr-1 text-xs text-primary">{n + 1}</span> : null}
            {g.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The idea and the kind of story: genres that combine (the first leads), a
 * structure, optional techniques, the dials, the format and the language.
 * Submitting queues the directions; the story page shows them when ready.
 */
export function NewStoryForm(props: { brands: Array<{ id: string; name: string }>; characters: Array<{ id: string; name: string }>; start: { brandId: string | null; idea: string } }) {
  const router = useRouter();
  const [idea, setIdea] = useState(props.start.idea);
  const [brandId, setBrandId] = useState<string>(props.start.brandId ?? "");
  const [characterIds, setCharacterIds] = useState<string[]>([]);
  const [genres, setGenres] = useState<string[]>(["cinematic-drama"]);
  const [structure, setStructure] = useState("three-act");
  const [techniques, setTechniques] = useState<string[]>([]);
  const [format, setFormat] = useState("short");
  const [language, setLanguage] = useState("en-KE");
  const [controls, setControls] = useState<StoryControls>({ pacing: 3, emotion: 3, comedy: 2, suspense: 3, complexity: 3, dialogue: 3, chronology: "linear", ending: "uplifting", narration: "none", audience: "everyone", culture: "Contemporary Kenya", pictureStyle: "film" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const structureInfo = STRUCTURES.find((x) => x.key === structure);

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await callApi<{ story: { id: string } }>("/api/stories", "POST", {
      idea,
      brandId: brandId || null,
      characterIds,
      genres,
      structure,
      techniques,
      format,
      language,
      controls,
    });
    setBusy(false);
    if (!res.ok || !res.data) return setError(res.error?.message ?? "Could not start the story.");
    router.push(`/app/stories/${res.data.story.id}`);
  }

  const set = <K extends keyof StoryControls>(k: K, v: StoryControls[K]) => setControls((c) => ({ ...c, [k]: v }));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <section className="card p-5" aria-labelledby="idea-h">
          <h2 id="idea-h" className="mb-3 font-display text-lg font-bold">Your idea</h2>
          <label htmlFor="story-idea" className="label">
            What is the story about?
          </label>
          <textarea
            id="story-idea"
            className="input min-h-[120px] py-2"
            maxLength={2000}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            placeholder="A young Kenyan entrepreneur discovers that her business partner is secretly sabotaging her company."
          />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="story-brand" className="label">
                Brand (optional)
              </label>
              <select id="story-brand" className="input" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
                <option value="">No brand: an original story</option>
                {props.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted">With a brand, its tone, audience and always/never rules shape the story.</p>
            </div>
            <div>
              <label htmlFor="story-language" className="label">
                Language of the dialogue
              </label>
              <select id="story-language" className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {props.characters.length > 0 ? (
            <div className="mt-4">
              <p className="label">Cast from your characters (optional, up to 3)</p>
              <div className="flex flex-wrap gap-2">
                {props.characters.map((ch) => {
                  const on = characterIds.includes(ch.id);
                  return (
                    <button key={ch.id} type="button" aria-pressed={on} className={pill(on)} onClick={() => setCharacterIds(on ? characterIds.filter((x) => x !== ch.id) : characterIds.length < 3 ? [...characterIds, ch.id] : characterIds)}>
                      {ch.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>

        <section className="card p-5" aria-labelledby="genre-h">
          <h2 id="genre-h" className="font-display text-lg font-bold">Kind of story</h2>
          <p className="mb-3 text-sm text-muted">Pick up to three genres; they combine, and the first leads. For example African comedy with mystery.</p>
          <Chips list={GENRES} picked={genres} max={3} onChange={setGenres} label="Genres" />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="story-structure" className="label">
                Structure
              </label>
              <select id="story-structure" className="input" value={structure} onChange={(e) => setStructure(e.target.value)}>
                {STRUCTURES.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </select>
              {structureInfo ? <p className="mt-1 text-xs text-muted">{structureInfo.summary} Beats: {structureInfo.beats.join(" · ")}.</p> : null}
            </div>
            <div>
              <label htmlFor="story-format" className="label">
                Format
              </label>
              <select id="story-format" className="input" value={format} onChange={(e) => setFormat(e.target.value)}>
                {STORY_FORMATS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted">Each scene becomes one clip of 4 to 30 seconds.</p>
            </div>
          </div>
          <p className="label mt-5">Storytelling techniques (optional, up to 4)</p>
          <Chips list={TECHNIQUES} picked={techniques} max={4} onChange={setTechniques} label="Techniques" />
        </section>
      </div>

      <aside className="space-y-6">
        <section className="card p-5" aria-labelledby="dials-h">
          <h2 id="dials-h" className="mb-3 font-display text-lg font-bold">Story controls</h2>
          <div className="space-y-4">
            {DIALS.map((d) => (
              <div key={d.key}>
                <label htmlFor={`dial-${d.key}`} className="flex items-center justify-between text-sm">
                  <span>{d.label}</span>
                  <span className="text-xs text-muted">{controls[d.key]} of 5</span>
                </label>
                <input id={`dial-${d.key}`} type="range" min={1} max={5} step={1} value={controls[d.key]} onChange={(e) => set(d.key, Number(e.target.value))} className="mt-1 w-full accent-primary" />
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{d.low}</span>
                  <span>{d.high}</span>
                </div>
              </div>
            ))}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="c-chronology" className="label">Chronology</label>
                <select id="c-chronology" className="input" value={controls.chronology} onChange={(e) => set("chronology", e.target.value as StoryControls["chronology"])}>
                  {CHRONOLOGY.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="c-ending" className="label">Ending</label>
                <select id="c-ending" className="input" value={controls.ending} onChange={(e) => set("ending", e.target.value as StoryControls["ending"])}>
                  {ENDINGS.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="c-narration" className="label">Narration</label>
                <select id="c-narration" className="input" value={controls.narration} onChange={(e) => set("narration", e.target.value as StoryControls["narration"])}>
                  {NARRATION.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="c-audience" className="label">Audience</label>
                <select id="c-audience" className="input" value={controls.audience} onChange={(e) => set("audience", e.target.value as StoryControls["audience"])}>
                  {AUDIENCES.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="c-culture" className="label">Cultural context</label>
              <input id="c-culture" className="input" maxLength={200} value={controls.culture} onChange={(e) => set("culture", e.target.value)} />
            </div>
          </div>
        </section>

        <section className="card p-5">
          <button type="button" className="btn-primary w-full" disabled={busy || idea.trim().length < 10 || genres.length === 0} onClick={submit}>
            <Sparkles className="mr-1.5 inline h-4 w-4" />
            {busy ? "Starting…" : "Propose story directions"}
          </button>
          {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
          <p className="mt-3 text-xs text-muted">
            The writer proposes three to five directions in about a minute. Writing uses your plan&apos;s AI writing allowance; no credits are spent until you make a scene into video.
          </p>
        </section>
      </aside>
    </div>
  );
}
