"use client";

import { Check, Clapperboard, FileDown, Film, ImagePlus, Loader2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { callApi } from "@/components/json-form";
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
 * The story from page to film, in order: read the storybook (PDF or Word), draw every scene, make
 * every scene's clip, put the film together, and open it in the Studio. Each step says where it
 * stands and does its job in one press; the price is on the button before anything is charged.
 */
export function StorySteps({ story, onStory, setError }: { story: StoryView; onStory: (s: StoryView) => void; setError: (e: string | null) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const scenes = story.scenes;
  const drawn = scenes.filter((s) => s.picture?.status === "READY").length;
  const drawing = scenes.filter((s) => s.picture?.status === "GENERATING").length;
  const toDraw = scenes.filter((s) => !s.picture || s.picture.status === "FAILED");
  const drawCredits = toDraw.reduce((n, s) => n + s.pictureCredits, 0);
  const made = scenes.filter((s) => s.asset?.status === "READY").length;
  const making = scenes.filter((s) => s.asset?.status === "GENERATING").length;
  const waiting = scenes.filter((s) => s.quote && !s.quote.generated);
  const waitingCredits = waiting.reduce((n, s) => n + (s.quote?.credits ?? 0), 0);
  const unquoted = scenes.filter((s) => !(s.quote && !s.quote.generated) && !(s.asset && s.asset.status !== "FAILED"));
  const film = story.film;

  async function run(key: string, action: "draw" | "produce" | "generate") {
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
      <p className="text-sm text-muted">Read the storybook first; then draw the scenes, make their clips and put the film together. You see each price before anything is charged.</p>
      <ol className="mt-2">
        <Step n={1} done={false} title="Read the storybook" body={`Every scene on its own page${drawn ? `, with ${drawn} picture${drawn === 1 ? "" : "s"}` : ""}. Share it, print it or edit it before you make anything.`}>
          <a href={`/api/stories/${story.id}/book?format=pdf`} className="btn-quiet !min-h-[36px] text-sm" download>
            <FileDown className="mr-1 inline h-4 w-4" /> PDF
          </a>
          <a href={`/api/stories/${story.id}/book?format=docx`} className="btn-quiet !min-h-[36px] text-sm" download>
            <FileDown className="mr-1 inline h-4 w-4" /> Word
          </a>
        </Step>
        <Step
          n={2}
          done={drawn === scenes.length}
          title="Draw every scene"
          body={
            drawn === scenes.length
              ? "Every scene has its picture. Each clip starts from it."
              : `${drawn} of ${scenes.length} drawn${drawing ? `, ${drawing} being drawn` : ""}. Pictures use the story's characters, setting and look, and start each clip.`
          }
        >
          {toDraw.length ? (
            <button type="button" className="btn-quiet !min-h-[36px] text-sm" disabled={busy !== null} onClick={() => run("draw", "draw")}>
              {busy === "draw" ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1 inline h-4 w-4" />}
              Draw {toDraw.length === scenes.length ? "every scene" : `the other ${toDraw.length}`} · {drawCredits} credits
            </button>
          ) : null}
        </Step>
        <Step
          n={3}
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
          n={4}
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
        <Step n={5} done={false} title="Carry on in the Studio" body="The clips and the film are in the story's Studio project: change one, build on it, or make more from it.">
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
