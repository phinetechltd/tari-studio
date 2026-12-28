"use client";

import { FileUp, LoaderIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

const MAX_MB = 40;

/** "Bring in a storybook": a PDF someone already has becomes a story with its scenes, pictures and cast. */
export function ImportStorybook({ className = "btn-ghost" }: { className?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setError(null);
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return setError("Choose the storybook as a PDF.");
    if (file.size > MAX_MB * 1024 * 1024) return setError(`A storybook PDF can be at most ${MAX_MB} MB.`);
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/stories/import", { method: "POST", body: form, credentials: "same-origin" });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: { story?: { id: string } }; error?: { message?: string } } | null;
      if (res.ok && body?.ok && body.data?.story) {
        router.push(`/app/stories/${body.data.story.id}`);
        return;
      }
      setError(body?.error?.message ?? "The storybook could not be uploaded. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        aria-label="Storybook PDF"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />} {busy ? "Uploading…" : "Bring in a storybook PDF"}
      </button>
      {error ? (
        <span role="alert" className="max-w-xs text-right text-xs text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
