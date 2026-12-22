"use client";

import { Brain, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import { callApi } from "@/components/json-form";

export interface MemoryNote {
  id: string;
  text: string;
  source: "LEARNED" | "MANUAL";
  updatedAt: string;
}

/**
 * "What the Studio has learned": the notes the prompt director keeps in mind for
 * this brand. Learned notes come from thumbs and reasons on finished results;
 * the team's own notes are never changed by the Studio.
 */
export function BrandMemoryPanel({ brandId, initial, canEdit }: { brandId: string; initial: MemoryNote[]; canEdit: boolean }) {
  const [notes, setNotes] = useState<MemoryNote[]>(initial);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const r = await callApi<MemoryNote>(`/api/brands/${brandId}/memory`, "POST", { text: draft });
      if (!r.ok || !r.data) return setError(r.error?.message ?? "The note was not saved.");
      setNotes((n) => [r.data!, ...n]);
      setDraft("");
    });

  const save = (id: string, text: string) =>
    run(async () => {
      const r = await callApi<MemoryNote>(`/api/brands/memory/${id}`, "PATCH", { text });
      if (!r.ok || !r.data) return setError(r.error?.message ?? "The note was not saved.");
      setNotes((n) => n.map((x) => (x.id === id ? r.data! : x)));
      setEditing(null);
    });

  const remove = (id: string) =>
    run(async () => {
      const r = await callApi(`/api/brands/memory/${id}`, "DELETE");
      if (!r.ok) return setError(r.error?.message ?? "The note was not removed.");
      setNotes((n) => n.filter((x) => x.id !== id));
    });

  const forget = (which: "LEARNED" | "ALL") =>
    run(async () => {
      if (!window.confirm(which === "ALL" ? "Forget every note, including your team's own?" : "Forget what the Studio learned from feedback? Your team's notes stay.")) return;
      const r = await callApi<{ removed: number }>(`/api/brands/${brandId}/memory`, "DELETE", { which });
      if (!r.ok) return setError(r.error?.message ?? "Nothing was forgotten.");
      setNotes((n) => (which === "ALL" ? [] : n.filter((x) => x.source === "MANUAL")));
      setNotice(`${r.data?.removed ?? 0} note${r.data?.removed === 1 ? "" : "s"} forgotten.`);
    });

  const manual = notes.filter((n) => n.source === "MANUAL");
  const learned = notes.filter((n) => n.source === "LEARNED");

  const row = (n: MemoryNote) => (
    <li key={n.id} className="flex items-start gap-2 border-b border-line/60 py-2 last:border-0">
      {editing?.id === n.id ? (
        <form
          className="flex flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(n.id, editing.text);
          }}
        >
          <label className="sr-only" htmlFor={`note-${n.id}`}>Note</label>
          <input id={`note-${n.id}`} className="input min-h-[36px] flex-1 py-1" maxLength={200} value={editing.text} autoFocus onChange={(e) => setEditing({ id: n.id, text: e.target.value })} />
          <button type="submit" className="btn-primary min-h-[36px] px-3" disabled={busy} aria-label="Save note"><Check className="h-4 w-4" /></button>
          <button type="button" className="btn-quiet min-h-[36px] px-3" onClick={() => setEditing(null)} aria-label="Cancel"><X className="h-4 w-4" /></button>
        </form>
      ) : (
        <>
          <span className="flex-1 text-sm text-ink">{n.text}</span>
          {canEdit && (
            <span className="flex shrink-0 gap-1">
              <button type="button" className="btn-quiet min-h-[32px] px-2" disabled={busy} onClick={() => setEditing({ id: n.id, text: n.text })} aria-label={`Edit note: ${n.text}`}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button type="button" className="btn-quiet min-h-[32px] px-2" disabled={busy} onClick={() => void remove(n.id)} aria-label={`Remove note: ${n.text}`}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </span>
          )}
        </>
      )}
    </li>
  );

  return (
    <section aria-labelledby="brand-memory" className="card mb-8 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Brain className="h-5 w-5 text-primary" aria-hidden />
        <h2 id="brand-memory" className="mr-auto text-lg font-medium">What the Studio has learned</h2>
        {canEdit && notes.length > 0 && (
          <span className="flex gap-2 text-xs">
            {learned.length > 0 && (
              <button type="button" className="btn-quiet min-h-[32px] px-3 text-xs" disabled={busy} onClick={() => void forget("LEARNED")}>Forget learned</button>
            )}
            <button type="button" className="btn-quiet min-h-[32px] px-3 text-xs" disabled={busy} onClick={() => void forget("ALL")}>Forget all</button>
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        The Studio keeps these in mind for every image and video of this brand. It learns from the thumbs and reasons people give finished results; your
        team&apos;s own notes are never changed.
      </p>

      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-success">{notice}</p>}

      {canEdit && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim().length >= 3) void add();
          }}
        >
          <label className="sr-only" htmlFor="new-brand-note">Add a note</label>
          <input id="new-brand-note" className="input min-h-[40px] flex-1" maxLength={200} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Always show the label facing the camera" />
          <button type="submit" className="btn-primary min-h-[40px] px-3" disabled={busy || draft.trim().length < 3}>
            <Plus className="h-4 w-4" /> Add
          </button>
        </form>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-medium text-muted">Your team&apos;s notes ({manual.length})</h3>
          {manual.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : <ul className="mt-1">{manual.map(row)}</ul>}
        </div>
        <div>
          <h3 className="text-sm font-medium text-muted">Learned from feedback ({learned.length})</h3>
          {learned.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nothing yet. Rate results in the Studio with a thumbs up or down and a reason, and notes appear here a few minutes later.</p>
          ) : (
            <ul className="mt-1">{learned.map(row)}</ul>
          )}
        </div>
      </div>
    </section>
  );
}
