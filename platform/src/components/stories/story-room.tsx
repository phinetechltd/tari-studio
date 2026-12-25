"use client";

import { BookOpenText, Clapperboard, ImagePlus, Loader2, Pencil, RefreshCw, Sparkles, UserPlus, Wand2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { callApi } from "@/components/json-form";
import { Badge } from "@/components/ui";
import { byKey, formatOf, GENRES, STRUCTURES, TECHNIQUES } from "@/lib/narrative";
import type { SceneView, StoryView } from "@/server/stories";

import { FilmPanel } from "./film-panel";
import { StorySteps } from "./story-steps";

const label = (list: ReadonlyArray<{ key: string; label: string }>, k: string) => byKey(list, k)?.label ?? k;
const busyStatus = (s: StoryView) => s.status === "DIRECTIONS" || s.status === "DEVELOPING" || s.status === "IMPORTING";
const rendering = (s: StoryView) =>
  s.scenes.some((x) => x.asset?.status === "GENERATING" || x.picture?.status === "GENERATING") || s.film?.status === "ASSEMBLING" || s.cast.some((c) => c.drawing) || s.theme?.status === "GENERATING" || s.theme?.status === "DRAFT";

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full border border-line px-2 py-0.5 text-xs text-ink/75">{children}</span>;
}

function Waiting({ title, body }: { title: string; body: string }) {
  return (
    <section className="card flex items-start gap-4 p-6" role="status" aria-live="polite">
      <Loader2 className="mt-0.5 h-6 w-6 shrink-0 animate-spin text-primary" />
      <div>
        <h2 className="font-display text-lg font-bold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{body}</p>
      </div>
    </section>
  );
}

/** A page of the storybook: a numbered chapter with its own heading. */
function Page({ n, title, children, id }: { n: number; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="card relative scroll-mt-24 overflow-hidden p-4 sm:p-8" aria-labelledby={`page-${n}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-primary">Page {n}</p>
      <h2 id={`page-${n}`} className="mt-1 font-display text-2xl font-bold text-ink">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function SpeechBubble({ speaker, line, right }: { speaker: string; line: string; right: boolean }) {
  return (
    <div className={`flex ${right ? "justify-end" : "justify-start"}`}>
      <div className={`relative max-w-[85%] rounded-2xl border-2 border-ink/80 bg-[rgb(var(--c-raised,250_250_250))] px-4 py-2 text-ink shadow-sm ${right ? "rounded-br-sm" : "rounded-bl-sm"}`}>
        <p className="text-[11px] font-bold uppercase tracking-wide text-primary">{speaker}</p>
        <p className="font-medium leading-snug">“{line}”</p>
      </div>
    </div>
  );
}

function SceneEditor({ scene, onSave, onCancel, busy }: { scene: SceneView; onSave: (patch: Record<string, unknown>) => void; onCancel: () => void; busy: boolean }) {
  const [v, setV] = useState({
    title: scene.title,
    visual: scene.visual,
    action: scene.action,
    dialogue: scene.dialogue.map((d) => `${d.speaker}: ${d.line}`).join("\n"),
    narration: scene.narration ?? "",
    camera: scene.camera,
    lighting: scene.lighting,
    audio: scene.audio,
    seconds: String(scene.seconds),
  });
  const field = (k: keyof typeof v, title: string, rows = 2) => (
    <div>
      <label className="label" htmlFor={`${scene.id}-${k}`}>{title}</label>
      <textarea id={`${scene.id}-${k}`} rows={rows} className="input py-2" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </div>
  );
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-line p-4">
      {field("title", "Title", 1)}
      {field("visual", "What the audience sees", 4)}
      {field("action", "Action", 2)}
      {field("dialogue", "Dialogue (one line each: Speaker: words)", 4)}
      {field("narration", "Narration", 2)}
      <div className="grid gap-3 sm:grid-cols-3">
        {field("camera", "Camera", 2)}
        {field("lighting", "Lighting", 2)}
        {field("audio", "Sound", 2)}
      </div>
      <div className="w-32">
        <label className="label" htmlFor={`${scene.id}-seconds`}>Seconds (4 to 30)</label>
        <input id={`${scene.id}-seconds`} type="number" min={4} max={30} className="input" value={v.seconds} onChange={(e) => setV({ ...v, seconds: e.target.value })} />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            onSave({
              title: v.title,
              visual: v.visual,
              action: v.action,
              narration: v.narration.trim() || null,
              camera: v.camera,
              lighting: v.lighting,
              audio: v.audio,
              seconds: Number(v.seconds) || scene.seconds,
              dialogue: v.dialogue
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
                .map((l) => {
                  const i = l.indexOf(":");
                  return i > 0 ? { speaker: l.slice(0, i).trim(), line: l.slice(i + 1).trim() } : { speaker: "Voice", line: l };
                })
                .filter((d) => d.line),
            })
          }
        >
          Save the scene
        </button>
        <button type="button" className="btn-quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function ScenePanel({ scene, story, onStory, setError }: { scene: SceneView; story: StoryView; onStory: (s: StoryView) => void; setError: (e: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const speakers = [...new Set(scene.dialogue.map((d) => d.speaker))];
  const pictureReady = scene.picture?.status === "READY" && Boolean(scene.picture.fileUrl);
  // A finished picture is the clip's first frame unless the person unticks it.
  const [fromPicture, setFromPicture] = useState(scene.quote && !scene.quote.generated ? scene.startsFromPicture : true);
  useEffect(() => {
    if (scene.quote && !scene.quote.generated) setFromPicture(scene.startsFromPicture);
  }, [scene.quote, scene.startsFromPicture]);

  async function run(key: string, fn: () => Promise<{ ok: boolean; data?: { story?: StoryView }; error?: { message: string } }>) {
    setBusy(key);
    setError(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return setError(r.error?.message ?? "That did not work.");
    if (r.data?.story) onStory(r.data.story);
  }

  const produce = (opts: { fromPicture?: boolean } = {}) =>
    run("produce", () => callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/produce`, "POST", { again: Boolean(scene.quote?.generated), fromPicture: opts.fromPicture ?? fromPicture }));
  const themeDrawing = story.theme?.status === "GENERATING" || story.theme?.status === "DRAFT";
  const makePicture = () => run("picture", () => callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/picture`, "POST", {}));
  // Changing the first-frame choice on a waiting quote updates that quote (still nothing charged).
  const toggleFromPicture = (on: boolean) => {
    setFromPicture(on);
    if (scene.quote && !scene.quote.generated) void run("produce", () => callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/produce`, "POST", { fromPicture: on }));
  };
  const generate = () =>
    run("generate", async () => {
      const r = await callApi(`/api/studio/messages/${scene.quote!.messageId}/generate`, "POST");
      if (!r.ok) return r as { ok: false; error?: { message: string } };
      return callApi<{ story: StoryView }>(`/api/stories/${story.id}`, "GET");
    });

  return (
    <article id={`scene-${scene.position}`} className="scroll-mt-24 overflow-hidden rounded-2xl border-2 border-ink/70 bg-wash/[0.03]">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink/70 bg-primary/10 px-4 py-2">
        <p className="font-display text-sm font-bold uppercase tracking-wider">
          Scene {scene.position} · {scene.title}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {scene.beat ? <Badge tone="info">{scene.beat}</Badge> : null}
          <Badge tone="neutral">{scene.seconds} s</Badge>
          {scene.transition && scene.transition !== "cut" ? <Badge tone="neutral">then {scene.transition}</Badge> : null}
        </div>
      </header>
      <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4 p-4">
          {scene.summary ? <p className="text-sm text-muted">{scene.summary}</p> : null}
          <div className="rounded-xl border border-line bg-black/20 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">What the audience sees</p>
            <p className="mt-1 leading-relaxed text-ink/90">{scene.visual}</p>
            {scene.action ? <p className="mt-2 text-sm text-ink/75"><span className="font-semibold">Action: </span>{scene.action}</p> : null}
          </div>
          {scene.narration ? (
            <p className="rounded-lg border-l-4 border-primary bg-primary/10 px-3 py-2 text-sm italic text-ink/90">Narrator: “{scene.narration}”</p>
          ) : null}
          {scene.dialogue.length ? (
            <div className="space-y-2">
              {scene.dialogue.map((d, i) => (
                <SpeechBubble key={i} speaker={d.speaker} line={d.line} right={speakers.indexOf(d.speaker) % 2 === 1} />
              ))}
            </div>
          ) : null}
          {scene.wardrobe?.length ? (
            <p className="text-sm text-ink/80">
              <span className="font-semibold">Wearing: </span>
              {scene.wardrobe.map((w) => `${w.name}: ${w.outfit}`).join(" · ")}
            </p>
          ) : null}
          {scene.onScreenText.length ? <p className="text-sm"><span className="font-semibold">On screen: </span>{scene.onScreenText.map((t) => `“${t}”`).join(" · ")}</p> : null}
          {editing ? (
            <SceneEditor
              scene={scene}
              busy={busy === "save"}
              onCancel={() => setEditing(false)}
              onSave={(patch) => run("save", () => callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}`, "PATCH", patch)).then(() => setEditing(false))}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-quiet !min-h-[34px] !px-3 text-sm" onClick={() => setEditing(true)}>
                <Pencil className="mr-1 inline h-3.5 w-3.5" /> Edit
              </button>
              <input aria-label={`Ask the writer to change scene ${scene.position}`} className="input !min-h-[34px] min-w-[10rem] flex-1 text-sm sm:max-w-xs" placeholder="Ask the writer: make it funnier, add a twist…" value={ask} onChange={(e) => setAsk(e.target.value)} />
              <button
                type="button"
                className="btn-quiet !min-h-[34px] !px-3 text-sm"
                disabled={busy !== null || ask.trim().length < 3}
                onClick={() => run("rewrite", () => callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}`, "POST", { change: ask })).then(() => setAsk(""))}
              >
                {busy === "rewrite" ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : <Wand2 className="mr-1 inline h-3.5 w-3.5" />}
                Rewrite
              </button>
            </div>
          )}
        </div>
        <aside className="space-y-3 border-t-2 border-ink/70 p-4 text-sm md:border-l-2 md:border-t-0">
          <dl className="space-y-2">
            {[
              ["Characters", scene.characters.join(", ")],
              ["Camera", scene.camera],
              ["Lighting", scene.lighting],
              ["Sound", scene.audio],
              ["Emotion", scene.emotion],
              ["Transition", scene.transition],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted">{k}</dt>
                  <dd className="text-ink/85">{v}</dd>
                </div>
              ))}
          </dl>
          <div className="rounded-xl border border-line p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Picture</p>
            {pictureReady ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={scene.picture!.fileUrl!} alt={`Scene ${scene.position}: ${scene.title}`} className="mt-2 w-full rounded-lg" />
            ) : scene.picture?.status === "GENERATING" ? (
              <p className="mt-2 flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Drawing the scene; about a minute.</p>
            ) : themeDrawing && !scene.picture ? (
              <p className="mt-2 flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Drawing the story&apos;s theme picture first; this scene is drawn to match it.</p>
            ) : scene.picture?.status === "FAILED" ? (
              <p className="mt-2 text-danger">{scene.picture.error ?? "The picture could not be made."} Your credits were returned.</p>
            ) : (
              <p className="mt-2 text-muted">A still of this moment, drawn to match the story&apos;s theme picture: the same look, light, faces and clothes. It can start the scene&apos;s clip.</p>
            )}
            <button type="button" className="btn-quiet mt-2 w-full" disabled={busy !== null || scene.picture?.status === "GENERATING" || themeDrawing} onClick={makePicture}>
              {busy === "picture" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1 inline h-4 w-4" />}
              {pictureReady ? "New picture" : "Create picture"} · {scene.pictureCredits + (story.theme ? 0 : story.themeCredits)} credits
            </button>
          </div>
          <div className="rounded-xl border border-line p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">Production</p>
            {scene.asset?.status === "READY" && scene.asset.fileUrl ? (
              scene.asset.mediaType === "VIDEO" ? (
                <video src={scene.asset.fileUrl} controls playsInline className="mt-2 w-full rounded-lg" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={scene.asset.fileUrl} alt={`Scene ${scene.position}`} className="mt-2 w-full rounded-lg" />
              )
            ) : scene.asset?.status === "GENERATING" ? (
              <p className="mt-2 flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Making the clip; a few minutes.</p>
            ) : scene.asset?.status === "FAILED" ? (
              <p className="mt-2 text-danger">{scene.asset.error ?? "The clip could not be made. Your credits were returned."}</p>
            ) : null}
            {pictureReady ? (
              <label className="mt-2 flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" className="mt-1" checked={fromPicture} disabled={busy !== null} onChange={(e) => toggleFromPicture(e.target.checked)} />
                <span>Start the clip from the picture</span>
              </label>
            ) : null}
            {scene.quote && !scene.quote.generated ? (
              <>
                <p className="mt-2 text-muted">
                  Quote ready: {scene.quote.seconds ?? scene.seconds} s{scene.quote.model ? ` on ${scene.quote.model}` : ""}
                  {scene.startsFromPicture ? ", starting from the picture" : ""}.
                </p>
                <button type="button" className="btn-primary mt-2 w-full" disabled={busy !== null || scene.quote.credits === null} onClick={generate}>
                  {busy === "generate" ? "Starting…" : `Generate · ${scene.quote.credits ?? "?"} credits`}
                </button>
                {story.threadId ? (
                  <Link href={`/content?project=${story.threadId}`} className="mt-2 block text-center text-xs text-primary hover:underline">
                    Change the model or length in the Studio
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                <p className="mt-2 text-muted">About {scene.estimateCredits} credits for a {scene.seconds}-second clip. You see the exact price before anything is spent.</p>
                <button type="button" className="btn-quiet mt-2 w-full" disabled={busy !== null} onClick={() => produce()}>
                  <Clapperboard className="mr-1 inline h-4 w-4" />
                  {busy === "produce" ? "Preparing…" : scene.quote?.generated ? "Make another take" : "Make this scene"}
                </button>
              </>
            )}
          </div>
        </aside>
      </div>
    </article>
  );
}

/**
 * The story room: while the writer works it says so and polls; then the
 * person picks a direction; then the storybook reads page by page, with each
 * scene as a comic panel that can be edited, rewritten and produced.
 */
export function StoryRoom({ initial, canSaveCharacters }: { initial: StoryView; canSaveCharacters: boolean }) {
  const [story, setStory] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<number, boolean>>({});
  const [reChoose, setReChoose] = useState(false);

  const refresh = useCallback(async () => {
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}`, "GET");
    if (r.ok && r.data) setStory(r.data.story);
  }, [story.id]);

  useEffect(() => {
    const writing = story.screenplay?.state === "writing";
    if (!busyStatus(story) && !rendering(story) && !writing) return;
    const t = setTimeout(refresh, busyStatus(story) || writing ? 4000 : 10000);
    return () => clearTimeout(t);
  }, [story, refresh]);

  async function act(key: string, url: string, body: unknown) {
    setBusy(key);
    setError(null);
    const r = await callApi<{ story: StoryView }>(url, "POST", body);
    setBusy(null);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "That did not work.");
    setStory(r.data.story);
    setReChoose(false);
  }

  const f = formatOf(story.format);
  const book = story.book;
  const total = Math.max(1, story.totalSeconds);

  return (
    <div className="space-y-6">
      <header className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href="/app/stories" className="text-sm text-muted hover:text-ink">← Stories</Link>
            <h1 className="mt-1 font-display text-3xl font-extrabold tracking-tight">{story.title}</h1>
            <p className="mt-2 flex flex-wrap gap-1.5">
              {story.genres.map((g) => <Chip key={g}>{label(GENRES, g)}</Chip>)}
              <Chip>{label(STRUCTURES, story.structure)}</Chip>
              {story.techniques.map((x) => <Chip key={x}>{label(TECHNIQUES, x)}</Chip>)}
              <Chip>{f.label}</Chip>
              {story.brand ? <Chip>{story.brand.name}</Chip> : null}
            </p>
          </div>
          {story.status === "READY" ? (
            <div className="text-sm text-muted sm:text-right">
              <p>{story.scenes.length} scenes · {Math.round(story.totalSeconds)} s</p>
              <p>About {story.estimateCredits} credits to produce every scene</p>
            </div>
          ) : null}
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-danger">{error}</p> : null}
      </header>

      {story.status === "DIRECTIONS" ? <Waiting title="The writer is proposing directions" body="Three to five different ways to tell your story, usually in under a minute. You can leave this page." /> : null}
      {story.status === "DEVELOPING" ? <Waiting title="Writing the storybook" body="Characters, setting, every scene with dialogue and camera notes. Usually one to three minutes; you can leave this page." /> : null}
      {story.status === "IMPORTING" ? <Waiting title={story.error ? "Your storybook is waiting to be read" : "Reading your storybook"} body={story.error ?? "Every page is read for its scenes, pictures and characters; the cast goes into your characters with their portraits. Usually one to three minutes; you can leave this page."} /> : null}

      {story.status === "FAILED" ? (
        <section className="card p-6" role="alert">
          <h2 className="font-display text-lg font-bold">{story.imported ? "The storybook could not be read" : "The writer could not finish"}</h2>
          <p className="mt-1 text-sm text-muted">{story.error ?? "Something went wrong."}</p>
          <button
            type="button"
            className="btn-primary mt-4"
            disabled={busy !== null}
            onClick={() => (story.imported ? act("import", `/api/stories/${story.id}/import`, {}) : story.directions.length && story.chosen !== null ? act("develop", `/api/stories/${story.id}/develop`, { index: story.chosen, note: story.chosenNote }) : act("redo", `/api/stories/${story.id}/directions`, {}))}
          >
            <RefreshCw className="mr-1.5 inline h-4 w-4" /> Try again
          </button>
        </section>
      ) : null}

      {(story.status === "CHOOSING" || (story.status === "READY" && reChoose)) && story.directions.length ? (
        <section aria-labelledby="dirs-h">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="dirs-h" className="font-display text-xl font-bold">Choose a direction</h2>
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => act("redo", `/api/stories/${story.id}/directions`, {})}>
              <RefreshCw className="mr-1 inline h-4 w-4" /> New directions
            </button>
          </div>
          {story.status === "READY" ? <p className="mb-3 text-sm text-warning">Developing another direction replaces this storybook. Clips already made stay in your library.</p> : null}
          <label htmlFor="dir-note" className="label">A note for the writer (optional)</label>
          <textarea id="dir-note" className="input mb-4 py-2" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Keep the grandmother; make the ending funnier; set it in Mombasa…" />
          <ul className="grid gap-4 lg:grid-cols-2">
            {story.directions.map((d, i) => (
              <li key={i} className="card flex flex-col p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Direction {i + 1}</p>
                <h3 className="mt-1 font-display text-xl font-bold">{d.title}</h3>
                <p className="mt-2 text-ink/90">{d.logline}</p>
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {d.genres.map((g) => <Chip key={g}>{label(GENRES, g)}</Chip>)}
                  {d.structure ? <Chip>{label(STRUCTURES, d.structure)}</Chip> : null}
                  {d.techniques.map((x) => <Chip key={x}>{label(TECHNIQUES, x)}</Chip>)}
                </p>
                <dl className="mt-3 flex-1 space-y-1.5 text-sm">
                  {[["Hook", d.hook], ["Turn", d.twist], ["Ending", d.ending], ["Tone", d.tone], ["Why it works", d.whyItWorks]].filter(([, v]) => v).map(([k, v]) => (
                    <div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline text-muted">{v}</dd></div>
                  ))}
                </dl>
                <button type="button" className="btn-primary mt-4" disabled={busy !== null} onClick={() => act(`dev-${i}`, `/api/stories/${story.id}/develop`, { index: i, note: note.trim() || null })}>
                  <Sparkles className="mr-1.5 inline h-4 w-4" /> {busy === `dev-${i}` ? "Starting…" : "Develop this story"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {story.status === "READY" && book && !reChoose ? (
        <div className="space-y-6">
          <nav aria-label="Story timeline" className="card z-10 p-3 sm:sticky sm:top-16">
            <div className="flex h-9 w-full overflow-hidden rounded-lg border border-line">
              {story.scenes.map((s, i) => (
                <a
                  key={s.id}
                  href={`#scene-${s.position}`}
                  title={`Scene ${s.position}: ${s.title} (${s.seconds} s)`}
                  style={{ width: `${(s.seconds / total) * 100}%` }}
                  className={`flex min-w-[22px] items-center justify-center border-r border-line text-[11px] font-semibold last:border-r-0 hover:bg-primary/30 ${s.asset?.status === "READY" ? "bg-success/25" : i % 2 ? "bg-primary/10" : "bg-primary/20"}`}
                >
                  {s.position}
                </a>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted">Timeline: each block is a scene, its width its length. Green means the clip is made.</p>
          </nav>

          <StorySteps story={story} onStory={setStory} setError={setError} canCast={canSaveCharacters} />

          <section className="relative overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/25 via-wash/[0.04] to-transparent p-8 sm:p-12" aria-label="Cover">
            <BookOpenText className="h-8 w-8 text-primary" />
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.3em] text-primary">{story.brand ? `${story.brand.name} presents` : "A story"}</p>
            <h2 className="mt-2 font-display text-4xl font-extrabold leading-tight sm:text-5xl">{book.title}</h2>
            {book.logline ? <p className="mt-4 max-w-2xl text-lg text-ink/85">{book.logline}</p> : null}
            {book.tagline ? <p className="mt-6 font-display text-xl italic text-primary">“{book.tagline}”</p> : null}
            <button type="button" className="btn-quiet mt-6 !min-h-[36px] text-sm" onClick={() => setReChoose(true)}>Choose another direction</button>
          </section>

          <Page n={1} title="The premise">
            <p className="leading-relaxed text-ink/90">{book.premise}</p>
            {book.theme ? <p className="mt-3 text-sm text-muted"><span className="font-semibold text-ink">Theme: </span>{book.theme}</p> : null}
          </Page>

          <Page n={2} title="The characters">
            <ul className="grid gap-4 md:grid-cols-2">
              {book.characters.map((ch, i) => (
                <li key={ch.name} className="rounded-2xl border border-line p-4">
                  <div className="flex items-start justify-between gap-2">
                    {story.cast[i]?.picture ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={story.cast[i]!.picture!} alt={`${ch.name}'s portrait`} className="h-20 w-16 shrink-0 rounded-lg border border-line object-cover" loading="lazy" />
                    ) : story.cast[i]?.drawing ? (
                      <span className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-line text-muted" aria-label="Portrait being drawn">
                        <Loader2 className="h-4 w-4 animate-spin" />
                      </span>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-lg font-bold">{ch.name}</h3>
                      {ch.role ? <p className="text-sm text-primary">{ch.role}</p> : null}
                    </div>
                    {canSaveCharacters ? (
                      <button
                        type="button"
                        className="btn-quiet !min-h-[32px] !px-2 text-xs"
                        disabled={busy !== null || saved[i] || Boolean(story.cast[i]?.characterId)}
                        onClick={async () => {
                          setBusy(`char-${i}`);
                          const r = await callApi(`/api/stories/${story.id}/characters`, "POST", { index: i });
                          setBusy(null);
                          if (!r.ok) return setError(r.error?.message ?? "Could not save the character.");
                          setSaved((x) => ({ ...x, [i]: true }));
                        }}
                      >
                        <UserPlus className="mr-1 inline h-3.5 w-3.5" /> {saved[i] || story.cast[i]?.characterId ? "In your characters" : "Save to characters"}
                      </button>
                    ) : null}
                  </div>
                  <dl className="mt-2 space-y-1 text-sm">
                    {[["Wants", ch.want], ["Flaw", ch.flaw], ["Looks", ch.look], ["Wears", ch.outfit ?? ""], ["Voice", ch.voice], ["Arc", ch.arc]].filter(([, v]) => v).map(([k, v]) => (
                      <div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline text-muted">{v}</dd></div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </Page>

          <Page n={3} title="The world">
            <dl className="grid gap-3 sm:grid-cols-3 text-sm">
              {[["Place", book.setting.place], ["Time", book.setting.time], ["World", book.setting.world]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><dt className="font-semibold">{k}</dt><dd className="text-muted">{v}</dd></div>
              ))}
            </dl>
          </Page>

          <Page n={4} title="The conflict">
            <p className="leading-relaxed text-ink/90">{book.conflict}</p>
            {book.progression.length ? (
              <ol className="mt-4 space-y-2 border-l-2 border-primary/40 pl-4">
                {book.progression.map((b, i) => (
                  <li key={i}><span className="font-semibold">{b.beat}: </span><span className="text-muted">{b.summary}</span></li>
                ))}
              </ol>
            ) : null}
          </Page>

          <Page n={5} title="Scene by scene">
            <div className="space-y-6">
              {story.scenes.map((s) => (
                <ScenePanel key={s.id} scene={s} story={story} onStory={setStory} setError={setError} />
              ))}
            </div>
          </Page>

          <Page n={6} title="Climax and resolution">
            <p className="leading-relaxed text-ink/90"><span className="font-semibold">Climax. </span>{book.climax}</p>
            <p className="mt-3 leading-relaxed text-ink/90"><span className="font-semibold">Resolution. </span>{book.resolution}</p>
          </Page>

          <Page n={7} title="Production blueprint">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {[
                ["Format", `${f.label}, ${f.aspectRatio}`],
                ["Length", `${Math.round(story.totalSeconds)} seconds in ${story.scenes.length} scenes`],
                ["Estimated credits", `About ${story.estimateCredits} for one take of every scene`],
                ["Look", book.blueprint.look],
                ["Music", book.blueprint.music],
                ["Notes for the crew", book.blueprint.notes],
              ].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><dt className="font-semibold">{k}</dt><dd className="text-muted">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-4 text-xs text-muted">Each scene is made as its own clip; the next page joins them into one film.</p>
          </Page>

          <Page n={8} title="The film" id="film">
            <p className="mb-4 text-sm text-muted">
              Choose which scenes go in and trim their ends. Put your own pictures and clips into any scene, at the second they should play: the scene&apos;s clip is cut there and carries on after,
              and what you put in fades in and out to blend. The film is joined in scene order, framed for {f.aspectRatio}, with captions from the script.
            </p>
            <FilmPanel story={story} onStory={setStory} setError={setError} />
          </Page>
        </div>
      ) : null}
    </div>
  );
}
