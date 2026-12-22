"use client";

import { Download, Film, Loader2, Share2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { callApi } from "@/components/json-form";
import { Badge } from "@/components/ui";
import type { SceneView, StoryView } from "@/server/stories";

import { SceneInserts } from "./scene-inserts";

function EditRow({ story, scene, onStory, setError }: { story: StoryView; scene: SceneView; onStory: (s: StoryView) => void; setError: (e: string | null) => void }) {
  const [trimStart, setTrimStart] = useState(String(scene.edit.trimStart));
  const [trimEnd, setTrimEnd] = useState(String(scene.edit.trimEnd));
  const ready = scene.asset?.status === "READY" && scene.asset.mediaType === "VIDEO";
  const clipSeconds = scene.asset?.durationSeconds ?? scene.seconds;
  const kept = Math.max(1, clipSeconds - (Number(trimStart) || 0) - (Number(trimEnd) || 0));

  async function save(patch: Record<string, unknown>) {
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/edit`, "PATCH", patch);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "Could not save the edit.");
    onStory(r.data.story);
  }

  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line py-3 last:border-0">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={scene.edit.include} onChange={(e) => save({ include: e.target.checked })} aria-label={`Scene ${scene.position} in the film`} />
        <span className="font-semibold">{scene.position}</span>
      </label>
      <div className="min-w-0 flex-1 basis-[11rem]">
        <p className="truncate font-medium">{scene.title}</p>
        <p className="text-xs text-muted">
          {ready
            ? `Clip ready, ${clipSeconds} s${scene.inserts.length ? ` · ${scene.inserts.length} put in` : ""}`
            : scene.asset?.status === "GENERATING"
              ? "Clip being made"
              : scene.inserts.length
                ? `Made of what you put in (${scene.inserts.length})`
                : "No clip yet: make it in the scene above, or put a picture or clip in"}
        </p>
      </div>
      <label className="flex flex-col text-xs text-muted">
        Cut from start (s)
        <input type="number" min={0} max={29} step={0.5} className="input !min-h-[34px] mt-1 w-24" value={trimStart} disabled={!ready} onChange={(e) => setTrimStart(e.target.value)} onBlur={() => Number(trimStart) !== scene.edit.trimStart && save({ trimStart: Number(trimStart) || 0 })} />
      </label>
      <label className="flex flex-col text-xs text-muted">
        Cut from end (s)
        <input type="number" min={0} max={29} step={0.5} className="input !min-h-[34px] mt-1 w-24" value={trimEnd} disabled={!ready} onChange={(e) => setTrimEnd(e.target.value)} onBlur={() => Number(trimEnd) !== scene.edit.trimEnd && save({ trimEnd: Number(trimEnd) || 0 })} />
      </label>
      {ready && scene.edit.include ? <span className="text-sm text-muted">{Math.round(kept * 10) / 10} s</span> : null}
      <SceneInserts story={story} scene={scene} onStory={onStory} setError={setError} />
    </li>
  );
}

/**
 * The film: which scenes are in it and their trims, captions, and the button
 * that joins the clips. The finished film is a library asset: watch it here,
 * download it with its captions, or post it from Social.
 */
export function FilmPanel({ story, onStory, setError }: { story: StoryView; onStory: (s: StoryView) => void; setError: (e: string | null) => void }) {
  const [burn, setBurn] = useState(story.film?.burnCaptions ?? true);
  const [busy, setBusy] = useState(false);
  const included = story.scenes.filter((s) => s.edit.include);
  const missing = included.filter((s) => !(s.asset?.status === "READY" && s.asset.mediaType === "VIDEO") && s.inserts.length === 0);
  const film = story.film;

  async function assemble() {
    setBusy(true);
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}/film`, "POST", { burnCaptions: burn });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "Could not start the film.");
    onStory(r.data.story);
  }

  return (
    <div className="space-y-5">
      <ul aria-label="Scenes in the film">
        {story.scenes.map((s) => (
          <EditRow key={`${s.id}-${s.edit.trimStart}-${s.edit.trimEnd}`} story={story} scene={s} onStory={onStory} setError={setError} />
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={burn} onChange={(e) => setBurn(e.target.checked)} />
          Draw the captions onto the video
        </label>
        <button type="button" className="btn-primary" disabled={busy || film?.status === "ASSEMBLING" || included.length === 0 || missing.length > 0} onClick={assemble}>
          <Film className="mr-1.5 inline h-4 w-4" />
          {film?.status === "READY" ? "Put the film together again" : "Put the film together"}
        </button>
        <span className="text-xs text-muted">Free: no credits. Captions come from the script.</span>
      </div>
      {missing.length > 0 && included.length > 0 ? (
        <p className="text-sm text-warning">
          Make the clip for scene{missing.length > 1 ? "s" : ""} {missing.map((s) => s.position).join(", ")} first, put a picture or clip of your own in, or untick {missing.length > 1 ? "them" : "it"} to leave {missing.length > 1 ? "them" : "it"} out.
        </p>
      ) : null}

      {film?.status === "ASSEMBLING" ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Putting the film together; usually under a minute. You can leave this page.
        </p>
      ) : null}
      {film?.status === "FAILED" ? <p role="alert" className="text-sm text-danger">{film.error ?? "The film could not be put together."}</p> : null}
      {film?.status === "READY" && film.asset?.fileUrl ? (
        <div className="rounded-2xl border border-line p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge tone="success">Film ready</Badge>
            <span className="text-sm text-muted">{film.seconds} seconds{film.burnCaptions ? ", captions on the video" : ""}</span>
          </div>
          <video src={film.asset.fileUrl} controls playsInline className={`w-full rounded-xl bg-black ${story.format === "ad" || story.format === "short" ? "max-h-[640px] object-contain" : ""}`}>
            {film.hasCaptions ? <track kind="captions" src={`/api/stories/${story.id}/film/captions?format=vtt`} srcLang={story.language.slice(0, 2)} label="Captions" default={!film.burnCaptions} /> : null}
          </video>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`${film.asset.fileUrl}?download=1`} className="btn-quiet !min-h-[36px] text-sm" download>
              <Download className="mr-1 inline h-4 w-4" /> Download MP4
            </a>
            {film.hasCaptions ? (
              <>
                <a href={`/api/stories/${story.id}/film/captions?format=srt`} className="btn-quiet !min-h-[36px] text-sm">
                  <Download className="mr-1 inline h-4 w-4" /> Captions (.srt)
                </a>
                <a href={`/api/stories/${story.id}/film/captions?format=vtt`} className="btn-quiet !min-h-[36px] text-sm">
                  <Download className="mr-1 inline h-4 w-4" /> Captions (.vtt)
                </a>
              </>
            ) : null}
            <Link href="/app/social" className="btn-quiet !min-h-[36px] text-sm">
              <Share2 className="mr-1 inline h-4 w-4" /> Post it from Social
            </Link>
            {story.threadId ? (
              <Link href={`/content?project=${story.threadId}`} className="btn-primary !min-h-[36px] text-sm">
                <Wand2 className="mr-1 inline h-4 w-4" /> Open in the Studio
              </Link>
            ) : null}
          </div>
          <p className="mt-2 text-xs text-muted">The film is in the story&apos;s Studio project and your Library: build on it there, or post it to Facebook, Instagram or TikTok.</p>
        </div>
      ) : null}
    </div>
  );
}
