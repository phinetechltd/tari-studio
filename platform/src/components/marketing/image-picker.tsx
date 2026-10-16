"use client";

import { ImagePlus, LoaderIcon, Trash2, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { callApi } from "@/components/json-form";

import { uploadForm } from "./upload";

interface EmailImage {
  id: string;
  name: string;
  url: string;
  width: number | null;
  height: number | null;
}

/** Pictures already on the public site that suit an email (ads made in the Studio). */
const SITE_PICTURES = [
  { url: "/showcase/tari-ad-24s.jpg", name: "Tari campaign (wide)" },
  { url: "/showcase/tari-poster.jpg", name: "Tari poster (square)" },
  { url: "/showcase/tari-spot-5s.jpg", name: "Tari spot (wide)" },
];

/**
 * Choose a picture for an email: one uploaded before, a new upload (resized for email
 * and served publicly so inboxes can load it), a picture from the site, or an address.
 */
export function ImagePicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (url: string, alt: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<EmailImage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    if (open && images === null) {
      void callApi<{ images: EmailImage[] }>("/api/platform/marketing/images", "GET").then((r) => setImages(r.data?.images ?? []));
    }
  }, [open, images]);

  const pick = (u: string, fallbackAlt: string) => {
    onPick(u, alt.trim() || fallbackAlt);
    setAlt("");
    setUrl("");
    onClose();
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    const r = await uploadForm<{ image: EmailImage }>("/api/platform/marketing/images", form);
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!r.ok || !r.data) {
      setError(r.error ?? "The picture could not be uploaded.");
      return;
    }
    setImages((list) => [r.data!.image, ...(list ?? [])]);
  };

  const remove = async (img: EmailImage) => {
    if (!window.confirm(`Delete "${img.name}"? Emails already sent with it will show an empty space where it was.`)) return;
    const r = await callApi(`/api/platform/marketing/images/${img.id}`, "DELETE");
    if (r.ok) setImages((list) => (list ?? []).filter((i) => i.id !== img.id));
    else setError(r.error?.message ?? "Could not delete it.");
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="picker-title"
      className="m-auto w-[min(760px,calc(100vw-2rem))] rounded-3xl border border-wash/[0.1] bg-raised p-0 text-ink shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <h2 id="picker-title" className="flex-1 text-base font-semibold">
          Add a picture
        </h2>
        <button type="button" onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[70vh] space-y-5 overflow-y-auto p-5">
        <label className="block text-sm">
          <span className="label">Description (for people who cannot see pictures)</span>
          <input className="input" value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="e.g. Our showroom in Westlands" maxLength={120} />
        </label>

        <div>
          <div className="mb-2 flex items-center gap-2">
            <p className="flex-1 text-sm font-medium">Your pictures</p>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void upload(e.target.files?.[0])} />
            <button type="button" className="btn-quiet min-h-[36px] text-sm" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Upload
            </button>
          </div>
          {error && (
            <p className="mb-2 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {images === null ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <LoaderIcon className="h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : images.length === 0 ? (
            <p className="text-sm text-muted">Nothing uploaded yet. PNG, JPEG or WebP up to 10 MB; wide pictures are resized for email.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {images.map((img) => (
                <li key={img.id} className="group relative overflow-hidden rounded-xl border border-line">
                  <button type="button" className="block w-full" onClick={() => pick(img.url, img.name.replace(/\.[a-z]+$/i, ""))} title={`Use ${img.name}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.url} alt={img.name} className="aspect-square w-full object-cover" loading="lazy" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(img)}
                    className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity hover:bg-danger group-hover:opacity-100 focus:opacity-100"
                    aria-label={`Delete ${img.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">From the site</p>
          <ul className="grid grid-cols-3 gap-3">
            {SITE_PICTURES.map((p) => (
              <li key={p.url}>
                <button type="button" className="block w-full overflow-hidden rounded-xl border border-line" onClick={() => pick(p.url, p.name)} title={`Use ${p.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.name} className="aspect-video w-full object-cover" loading="lazy" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^https:\/\//i.test(url.trim())) pick(url.trim(), "Picture");
            else setError("Use a picture address that starts with https://");
          }}
        >
          <label className="min-w-0 flex-1 text-sm">
            <span className="label">Or a picture address</span>
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </label>
          <button type="submit" className="btn-quiet">
            <ImagePlus className="h-4 w-4" /> Use
          </button>
        </form>
      </div>
    </dialog>
  );
}
