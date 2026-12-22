"use client";

import { Film, ImagePlus, Library, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";

import { callApi } from "@/components/json-form";
import { friendlyStatus } from "@/lib/friendly-errors";
import type { SceneView, StoryView } from "@/server/stories";

interface LibraryItem {
  id: string;
  mediaType: string;
  prompt: string;
  fileUrl: string | null;
  durationSeconds: number | null;
}

/**
 * Pictures and clips put into one scene: your own upload, or something from the library. Each plays
 * at a second of the scene's clip (the clip carries on after it) or after the clip, faded in and out
 * so it blends with the footage around it. Free; the film is joined when you put it together.
 */
export function SceneInserts({ story, scene, onStory, setError }: { story: StoryView; scene: SceneView; onStory: (s: StoryView) => void; setError: (e: string | null) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[] | null>(null);
  const clipSeconds = scene.asset?.status === "READY" ? (scene.asset.durationSeconds ?? scene.seconds) : null;
  const full = scene.inserts.length >= 6;

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch(`/api/stories/${story.id}/scenes/${scene.id}/inserts`, { method: "POST", body: form, credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: { story: StoryView }; error?: { message: string } } | null;
      if (!json?.ok || !json.data) setError(json?.error?.message ?? friendlyStatus(res.status));
      else onStory(json.data.story);
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function addFromLibrary(assetId: string) {
    setBusy(true);
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/inserts`, "POST", { assetId });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error?.message ?? "Could not add it.");
    setLibrary(null);
    onStory(r.data.story);
  }

  async function openLibrary() {
    if (library) return setLibrary(null);
    const r = await callApi<LibraryItem[]>("/api/content/assets?status=READY&limit=12", "GET");
    if (!r.ok || !r.data) return setError(r.error?.message ?? "Could not open the library.");
    setLibrary(r.data.filter((a) => a.fileUrl));
  }

  async function save(next: SceneView["inserts"]) {
    setError(null);
    const r = await callApi<{ story: StoryView }>(`/api/stories/${story.id}/scenes/${scene.id}/edit`, "PATCH", { inserts: next.map((x) => ({ id: x.id, at: x.at, seconds: x.seconds })) });
    if (!r.ok || !r.data) return setError(r.error?.message ?? "Could not save it.");
    onStory(r.data.story);
  }

  const setField = (id: string, field: "at" | "seconds", raw: string) => {
    const v = raw.trim() === "" ? null : Number(raw);
    if (v !== null && !Number.isFinite(v)) return;
    const before = scene.inserts.find((x) => x.id === id);
    if (!before || before[field] === v) return;
    void save(scene.inserts.map((x) => (x.id === id ? { ...x, [field]: v } : x)));
  };

  return (
    <div className="mt-1 w-full basis-full space-y-2">
      {scene.inserts.length ? (
        <ul className="space-y-2" aria-label={`Put into scene ${scene.position}`}>
          {scene.inserts.map((x) => (
            <li key={`${x.id}-${x.at}-${x.seconds}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-black/10 p-2">
              {x.kind === "IMAGE" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={x.url} alt="" className="h-12 w-12 rounded-lg object-cover" />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-wash/10" aria-hidden>
                  <Film className="h-5 w-5 text-muted" />
                </span>
              )}
              <span className="min-w-0 flex-1 basis-[10rem] truncate text-sm">{x.name || (x.kind === "IMAGE" ? "Picture" : "Clip")}</span>
              <label className="flex flex-col text-xs text-muted">
                Plays at (s)
                <input
                  type="number"
                  min={0}
                  max={clipSeconds ?? 60}
                  step={0.5}
                  className="input !min-h-[32px] mt-1 w-24"
                  defaultValue={x.at ?? ""}
                  placeholder={clipSeconds ? "after clip" : "in order"}
                  onBlur={(e) => setField(x.id, "at", e.target.value)}
                />
              </label>
              <label className="flex flex-col text-xs text-muted">
                {x.kind === "IMAGE" ? "On screen (s)" : "Keep (s)"}
                <input
                  type="number"
                  min={0.5}
                  max={30}
                  step={0.5}
                  className="input !min-h-[32px] mt-1 w-24"
                  defaultValue={x.seconds ?? ""}
                  placeholder={x.kind === "IMAGE" ? "3" : "all"}
                  onBlur={(e) => setField(x.id, "seconds", e.target.value)}
                />
              </label>
              <button type="button" className="rounded-lg p-1.5 text-muted hover:text-ink" aria-label={`Remove ${x.name || "it"} from scene ${scene.position}`} onClick={() => void save(scene.inserts.filter((y) => y.id !== x.id))}>
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
          className="sr-only"
          aria-label={`Picture or clip for scene ${scene.position}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        <button type="button" className="btn-quiet !min-h-[32px] !px-3 text-xs" disabled={busy || full} onClick={() => fileRef.current?.click()}>
          {busy ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="mr-1 inline h-3.5 w-3.5" />}
          Add picture or clip
        </button>
        <button type="button" className="btn-quiet !min-h-[32px] !px-3 text-xs" disabled={busy || full} aria-expanded={Boolean(library)} onClick={() => void openLibrary()}>
          <Library className="mr-1 inline h-3.5 w-3.5" /> From your library
        </button>
        <span className="text-xs text-muted">{full ? "A scene holds 6. Remove one to add another." : "Set “Plays at” to cut into the clip at that second; it fades in and out."}</span>
      </div>

      {library ? (
        library.length ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Your library">
            {library.map((a) => (
              <li key={a.id}>
                <button type="button" disabled={busy} onClick={() => void addFromLibrary(a.id)} className="group relative block w-full overflow-hidden rounded-lg border border-line hover:border-primary" title={a.prompt}>
                  {a.mediaType === "IMAGE" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.fileUrl!} alt={a.prompt.slice(0, 80)} className="aspect-square w-full object-cover" loading="lazy" />
                  ) : (
                    <video src={a.fileUrl!} muted playsInline preload="metadata" className="aspect-square w-full object-cover" />
                  )}
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 text-[10px] text-white">{a.mediaType === "IMAGE" ? "Picture" : `${a.durationSeconds ?? ""} s clip`}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">Nothing finished in your library yet.</p>
        )
      ) : null}
    </div>
  );
}
