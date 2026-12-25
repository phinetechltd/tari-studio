"use client";

import { BookImage, Check, Clapperboard, FileDown, Film, ImagePlus, Loader2, MessagesSquare, RefreshCw, Users, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import type { PictureStyle } from "@/lib/narrative";
import { EDITION_LABELS } from "@/lib/storybook-editions";
import { PICTURE_STYLE_WORDS } from "@/lib/story-visuals";
import type { StoryView } from "@/server/stories";

interface Batch {
  story: StoryView;
  started: number;
  note: string | null;
  credits?: number;
}

function Step({ n, done, title, body, children }: { n: number; done: boolean; title: string; body: string; children?: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-b border-line py-3 last:border-0 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? "bg-success/25 text-success" : "bg-primary/20 text-primary"}`} aria-hidden>
        {done ? <Check className="h-4 w-4" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          <span className="sr-only">Step {n}{done ? ", done" : ""}: </span>
          {title}
        </p>
        <p className="text-sm text-muted">{body}</p>
      </div>
      {/* Under the text on a phone, beside it on wider screens */}
      <div className="col-start-2 flex flex-wrap gap-2 sm:col-start-3 sm:justify-end">{children}</div>
    </li>
  );
}

/**
 * The story from page to film, in order: bring the cast to life (portraits every scene is drawn
 * from), draw every scene as film stills or comic panels, read the storybook (storyboard, comic,
 * script or Word), make every scene's clip, put the film together, and open it in the Studio. Each
 * step says where it stands and does its job in one press; the price is on the button first.
 */
export function StorySteps({ story, onStory, setError, canCast = true }: { story: StoryView; onStory: (s: StoryView) => void; setError: (e: string | null) => void; canCast?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const scenes = story.scenes;
  const drawn = scenes.filter((s) => s.picture?.status === "READY").length;
  const drawing = scenes.filter((s) => s.picture?.status === "GENERATING").length;
  const toDraw = scenes.filter((s) => !s.picture || s.picture.status === "FAILED");
  const theme = story.theme;
  const themeDrawing = theme?.status === "GENERATING" || theme?.status === "DRAFT";
  const themeReady = theme?.status === "READY";
  // With no theme picture yet, it is drawn first and the scenes follow it.
  const themeFirst = !themeReady && !themeDrawing;
  const drawCredits = toDraw.reduce((n, s) => n + s.pictureCredits, 0) + (themeFirst ? story.themeCredits : 0);
  const made = scenes.filter((s) => s.asset?.status === "READY").length;
  const making = scenes.filter((s) => s.asset?.status === "GENERATING").length;
  const waiting = scenes.filter((s) => s.quote && !s.quote.generated);
  const waitingCredits = waiting.reduce((n, s) => n + (s.quote?.credits ?? 0), 0);
  const unquoted = scenes.filter((s) => !(s.quote && !s.quote.generated) && !(s.asset && s.asset.status !== "FAILED"));
  const film = story.film;
  const look: PictureStyle = story.controls.pictureStyle ?? "film";
  const cast = story.cast;
  const portraits = cast.filter((c) => c.picture).length;
  const portraitsDrawing = cast.filter((c) => c.drawing).length;
  const toPortrait = cast.filter((c) => !c.picture && !c.drawing).length;
  // A portrait costs about what a scene picture does.
  const portraitCredits = toPortrait * (scenes[0]?.pictureCredits ?? 0);
  const redrawCredits = scenes.filter((s) => s.picture?.status === "READY").reduce((n, s) => n + s.pictureCredits, 0);

  async function setLook(next: PictureStyle) {
    if (next === look) return;
    setBusy("look");
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}`, "PATCH", { pictureStyle: next });
    setBusy(null);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "That did not work.");
    onStory(r.data.story);
  }

  const sp = story.screenplay;
  async function writeScreenplay() {
    setBusy("screenplay");
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}/screenplay`, "POST", {});
    setBusy(null);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "That did not work.");
    onStory(r.data.story);
  }

  async function run(key: string, action: "draw" | "redraw" | "theme" | "cast" | "produce" | "generate") {
    setBusy(key);
    setError(null);
    setNote(null);
    const r = await callApi<Batch>(`/api/stories/${story.id}/all`, "POST", { action });
    setBusy(null);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "That did not work.");
    onStory(r.data.story);
    if (r.data.note) setNote(r.data.note);
  }

  return (
    <section className="card p-5" aria-labelledby="steps-h">
      <h2 id="steps-h" className="font-display text-lg font-bold">From story to film</h2>
      <p className="text-sm text-muted">Give the scenes their conversations first; then draw them, make their clips and put the film together. You see each price before anything is charged.</p>
      <ol className="mt-2">
        <Step
          n={1}
          done={!sp.needed && sp.state !== "writing"}
          title="Conversations, voices and wardrobe"
          body={
            sp.state === "writing"
              ? "Being written: what each character says in every scene, their voices, what they wear and how each scene joins the next. Usually one to three minutes; you can leave this page."
              : sp.state === "failed"
                ? "The writer did not finish this time. Try again; it usually works on the second go."
                : sp.needed
                  ? "Most scenes have no one speaking yet, so their clips would be silent. The writer turns each scene into a short conversation that fits its clip, gives everyone a voice and one outfit that stays the same from scene to scene, and picks each transition."
                  : "Every scene has its conversation, and everyone keeps the same clothes from scene to scene unless the story changes them. Edit any line in its scene, or write them all again."
          }
        >
          {sp.state === "writing" ? (
            <span className="inline-flex min-h-[36px] items-center text-sm text-muted">
              <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Writing…
            </span>
          ) : (
            <button type="button" className={`${sp.needed ? "btn-primary" : "btn-quiet"} !min-h-[36px] text-sm`} disabled={busy !== null} onClick={writeScreenplay}>
              {busy === "screenplay" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <MessagesSquare className="mr-1 inline h-4 w-4" />}
              {sp.needed ? "Write them" : "Write them again"} · free
            </button>
          )}
        </Step>
        <Step
          n={2}
          done={cast.length > 0 && portraits === cast.length}
          title="Bring the cast to life"
          body={
            portraits === cast.length && cast.length
              ? `All ${cast.length} characters are in your characters, each with a portrait. Every scene is drawn from them, so faces stay the same.`
              : `${portraits} of ${cast.length} characters have a portrait${portraitsDrawing ? `, ${portraitsDrawing} being drawn` : ""}. Keeps the whole cast in your characters and draws each one, so every scene and edition shows the same faces.`
          }
        >
          {canCast && toPortrait ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("cast", "cast")}>
              {busy === "cast" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <Users className="mr-1 inline h-4 w-4" />}
              Draw {toPortrait === cast.length ? "the cast" : `the other ${toPortrait}`} · about {portraitCredits} credits
            </button>
          ) : null}
        </Step>
        <Step
          n={3}
          done={drawn === scenes.length}
          title="Draw every scene"
          body={
            themeDrawing
              ? `The theme picture is being drawn. The scenes are drawn from it as soon as it is ready, so every picture shares one look.${drawn ? ` ${drawn} of ${scenes.length} drawn so far.` : ""}`
              : drawn === scenes.length
                ? `Every scene is drawn as ${PICTURE_STYLE_WORDS[look].label.toLowerCase()}, matching the theme picture's look, light, faces and clothes. Each clip starts from its picture.`
                : `${drawn} of ${scenes.length} drawn${drawing ? `, ${drawing} being drawn` : ""}. ${
                    themeReady
                      ? "Every scene is drawn to match the theme picture: the same look, light, faces and clothes."
                      : "A theme picture of the whole cast is drawn first; every scene is then drawn to match it, so the pictures belong together."
                  }`
          }
        >
          {theme?.fileUrl && theme.status === "READY" ? (
            <figure className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={theme.fileUrl} alt="The story's theme picture" className="h-12 w-16 rounded-md border border-line object-cover" />
              <figcaption className="text-xs text-muted">{theme.source === "book" ? "Theme: the book's first picture" : "Theme picture"}</figcaption>
            </figure>
          ) : null}
          <div role="radiogroup" aria-label="How the scenes are drawn" className="inline-flex overflow-hidden rounded-lg border border-line text-sm">
            {(Object.keys(PICTURE_STYLE_WORDS) as PictureStyle[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={look === k}
                disabled={busy !== null}
                onClick={() => setLook(k)}
                className={`min-h-[36px] px-3 ${look === k ? "bg-primary/20 font-semibold text-primary" : "text-muted hover:text-ink"}`}
              >
                {PICTURE_STYLE_WORDS[k].label}
              </button>
            ))}
          </div>
          {toDraw.length ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("draw", "draw")}>
              {busy === "draw" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1 inline h-4 w-4" />}
              Draw {toDraw.length === scenes.length ? "every scene" : `the other ${toDraw.length}`} · {drawCredits} credits
            </button>
          ) : null}
          {theme && !themeDrawing ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("theme", "theme")} title="Scenes already drawn stay as they are; draw them again to match the new theme.">
              {busy === "theme" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <Wand2 className="mr-1 inline h-4 w-4" />}
              {theme.source === "book" ? "Draw a theme picture" : "Draw the theme again"} · {story.themeCredits} credits
            </button>
          ) : null}
          {drawn > 0 ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("redraw", "redraw")}>
              {busy === "redraw" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1 inline h-4 w-4" />}
              Draw {drawn === 1 ? "it" : `all ${drawn}`} again · {redrawCredits} credits
            </button>
          ) : null}
        </Step>
        <Step n={4} done={false} title="Read the storybook" body={`${EDITION_LABELS.storyboard.short}: ${EDITION_LABELS.storyboard.about.toLowerCase()} ${EDITION_LABELS.comic.short}: ${EDITION_LABELS.comic.about.toLowerCase()} Share, print or edit it before you make anything.`}>
          {(["storyboard", "comic", "script"] as const).map((e) => (
            <a key={e} href={`/api/stories/${story.id}/book?format=pdf&edition=${e}`} className="btn-quiet !min-h-[36px] text-sm" download>
              {e === "script" ? <FileDown className="mr-1 inline h-4 w-4" /> : <BookImage className="mr-1 inline h-4 w-4" />} {EDITION_LABELS[e].short}
            </a>
          ))}
          <a href={`/api/stories/${story.id}/book?format=docx`} className="btn-quiet !min-h-[36px] text-sm" download>
            <FileDown className="mr-1 inline h-4 w-4" /> Word
          </a>
        </Step>
        <Step
          n={5}
          done={made === scenes.length}
          title="Make every scene"
          body={
            made === scenes.length
              ? "Every scene has its clip."
              : `${made} of ${scenes.length} clips made${making ? `, ${making} being made` : ""}${waiting.length ? `; ${waiting.length} priced and waiting` : ""}. Clips are made in the story's Studio project.`
          }
        >
          {unquoted.length ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("produce", "produce")}>
              {busy === "produce" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <Clapperboard className="mr-1 inline h-4 w-4" />}
              Price {unquoted.length === scenes.length ? "every scene" : `the other ${unquoted.length}`} · free
            </button>
          ) : null}
          {waiting.length ? (
            <button type="button" className="btn-primary !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("generate", "generate")}>
              {busy === "generate" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <Clapperboard className="mr-1 inline h-4 w-4" />}
              Make {waiting.length === 1 ? "it" : `all ${waiting.length}`} · {waitingCredits} credits
            </button>
          ) : null}
        </Step>
        <Step
          n={6}
          done={film?.status === "READY"}
          title="Put the film together"
          body={
            film?.status === "READY"
              ? `${film.seconds} seconds, ready. Put it together again after any change.`
              : film?.status === "ASSEMBLING"
                ? "Being put together; usually under a minute."
                : "Join the clips in order, add your own pictures and clips at any second, trim, and caption. Free."
          }
        >
          <a href="#film" className="btn-quiet !min-h-[36px] text-sm">
            <Film className="mr-1 inline h-4 w-4" /> Go to the film
          </a>
        </Step>
        <Step n={7} done={false} title="Carry on in the Studio" body="The clips and the film are in the story's Studio project: change one, build on it, or make more from it.">
          {story.threadId ? (
            <Link href={`/content?project=${story.threadId}`} className="btn-quiet !min-h-[36px] text-sm">
              <Wand2 className="mr-1 inline h-4 w-4" /> Open in the Studio
            </Link>
          ) : (
            <span className="text-xs text-muted">Opens once a scene is priced.</span>
          )}
        </Step>
      </ol>
      {note ? (
        <p role="status" className="mt-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          {note}
        </p>
      ) : null}
    </section>
  );
}
