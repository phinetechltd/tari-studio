"use client";

import { Bold, Braces, Heading2, ImageIcon, Italic, Link2, List, Minus, Monitor, MousePointerClick, Quote, Smartphone, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";

import { EXAMPLE_VALUES, MERGE_FIELDS, renderMarketingEmail, SNIPPETS, unknownMergeFields, type EmailBrand } from "@/lib/marketing-email";
import { cn } from "@/lib/utils";

import { ImagePicker } from "./image-picker";

export interface EmailDesign {
  subject: string;
  preheader: string;
  heroImage: string;
  body: string;
}

type Field = "subject" | "preheader" | "body";

/**
 * The email editor: subject, preview line, top picture and a Markdown body with a
 * toolbar (headings, bold, links, lists, pictures, buttons, merge fields), beside a live
 * preview in the company design at desktop or phone width. The preview uses the same
 * renderer as the real send (src/lib/marketing-email.ts), with example values.
 */
export function EmailDesigner({ value, onChange, brand, plansFrom }: { value: EmailDesign; onChange: (next: EmailDesign) => void; brand: EmailBrand; plansFrom: string }) {
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const preheaderRef = useRef<HTMLInputElement>(null);
  const lastField = useRef<Field>("body");
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState<"desktop" | "phone">("desktop");
  const [picker, setPicker] = useState<null | "body" | "hero">(null);
  const [buttonForm, setButtonForm] = useState<{ label: string; url: string } | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [frameHeight, setFrameHeight] = useState(900);

  const rendered = useMemo(
    () =>
      renderMarketingEmail({
        subject: value.subject,
        preheader: value.preheader,
        heroImage: value.heroImage || null,
        body: value.body,
        values: { ...EXAMPLE_VALUES, plans_from: plansFrom || EXAMPLE_VALUES.plans_from },
        brand,
        unsubscribeUrl: null,
      }),
    [value, brand, plansFrom],
  );
  // Links in the preview open in a new tab instead of inside the frame.
  const previewHtml = rendered.html.replace("<head>", '<head><base target="_blank">');
  const unknown = unknownMergeFields(`${value.subject} ${value.preheader} ${value.body}`);

  const set = (patch: Partial<EmailDesign>) => onChange({ ...value, ...patch });

  /** Wraps the selection in the body (or inserts the placeholder) and keeps it selected. */
  const wrap = (before: string, after: string, placeholder: string) => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? value.body.length;
    const end = el?.selectionEnd ?? value.body.length;
    const chosen = value.body.slice(start, end) || placeholder;
    set({ body: value.body.slice(0, start) + before + chosen + after + value.body.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + before.length, start + before.length + chosen.length);
    });
  };

  /** Puts text on a line of its own at the cursor (pictures, buttons, dividers). */
  const block = (text: string) => {
    const el = bodyRef.current;
    const at = el?.selectionStart ?? value.body.length;
    const head = value.body.slice(0, at);
    const tail = value.body.slice(at);
    const pre = !head ? "" : head.endsWith("\n\n") ? "" : head.endsWith("\n") ? "\n" : "\n\n";
    const post = tail.startsWith("\n") ? "\n" : "\n\n";
    set({ body: head + pre + text + post + tail });
    requestAnimationFrame(() => el?.focus());
  };

  /** Starts the current line with a marker (## for a heading, - for a list, > for a note). */
  const linePrefix = (prefix: string) => {
    const el = bodyRef.current;
    const at = el?.selectionStart ?? value.body.length;
    const lineStart = value.body.lastIndexOf("\n", at - 1) + 1;
    const line = value.body.slice(lineStart);
    const cleaned = line.replace(/^(#{1,3} |- |> )/, "");
    set({ body: value.body.slice(0, lineStart) + prefix + cleaned });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(lineStart + prefix.length, lineStart + prefix.length);
    });
  };

  /** Inserts {{field}} where the cursor was last (subject, preview line or body). */
  const merge = (key: string) => {
    const token = `{{${key}}}`;
    const field = lastField.current;
    const el = field === "body" ? bodyRef.current : field === "subject" ? subjectRef.current : preheaderRef.current;
    const current = value[field];
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    set({ [field]: current.slice(0, start) + token + current.slice(end) } as Partial<EmailDesign>);
    setMergeOpen(false);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const fitFrame = () => {
    const doc = frameRef.current?.contentDocument;
    if (doc?.body) setFrameHeight(Math.max(400, doc.body.scrollHeight + 8));
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="space-y-4">
        <label className="block text-sm">
          <span className="label">Subject</span>
          <input ref={subjectRef} className="input" value={value.subject} maxLength={200} onFocus={() => (lastField.current = "subject")} onChange={(e) => set({ subject: e.target.value })} placeholder="What the inbox shows first" />
        </label>
        <label className="block text-sm">
          <span className="label">Preview line</span>
          <input ref={preheaderRef} className="input" value={value.preheader} maxLength={200} onFocus={() => (lastField.current = "preheader")} onChange={(e) => set({ preheader: e.target.value })} placeholder="The grey line inboxes show after the subject" />
        </label>
        <div className="text-sm">
          <span className="label">Picture across the top</span>
          <div className="flex gap-2">
            <input className="input" value={value.heroImage} onChange={(e) => set({ heroImage: e.target.value })} placeholder="None (optional)" />
            <button type="button" className="btn-quiet shrink-0" onClick={() => setPicker("hero")}>
              <ImageIcon className="h-4 w-4" /> Choose
            </button>
            {value.heroImage ? (
              <button type="button" className="btn-ghost shrink-0 px-3" onClick={() => set({ heroImage: "" })} aria-label="Remove the top picture">
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="text-sm">
          <span className="label" id="body-label">
            Email
          </span>
          <div className="rounded-xl border border-line">
            <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-1.5 py-1" role="toolbar" aria-label="Formatting">
              <Tool label="Heading" onClick={() => linePrefix("## ")}>
                <Heading2 className="h-4 w-4" />
              </Tool>
              <Tool label="Bold" onClick={() => wrap("**", "**", "bold text")}>
                <Bold className="h-4 w-4" />
              </Tool>
              <Tool label="Italic" onClick={() => wrap("*", "*", "italic text")}>
                <Italic className="h-4 w-4" />
              </Tool>
              <Tool label="Link" onClick={() => wrap("[", "](https://)", "link text")}>
                <Link2 className="h-4 w-4" />
              </Tool>
              <Tool label="List" onClick={() => linePrefix("- ")}>
                <List className="h-4 w-4" />
              </Tool>
              <Tool label="Highlighted note" onClick={() => linePrefix("> ")}>
                <Quote className="h-4 w-4" />
              </Tool>
              <Tool label="Divider" onClick={() => block("---")}>
                <Minus className="h-4 w-4" />
              </Tool>
              <span className="mx-1 h-5 w-px bg-line" aria-hidden />
              <Tool label="Picture" onClick={() => setPicker("body")}>
                <ImageIcon className="h-4 w-4" />
              </Tool>
              <Tool label="Button" onClick={() => setButtonForm({ label: "", url: "/signup" })}>
                <MousePointerClick className="h-4 w-4" />
              </Tool>
              <div className="relative">
                <Tool label="Merge field" onClick={() => setMergeOpen((o) => !o)}>
                  <Braces className="h-4 w-4" />
                </Tool>
                {mergeOpen && (
                  <ul className="absolute left-0 top-10 z-20 w-64 rounded-xl border border-line bg-raised p-1 shadow-2xl">
                    {MERGE_FIELDS.map((f) => (
                      <li key={f.key}>
                        <button type="button" className="flex w-full flex-col rounded-lg px-3 py-2 text-left hover:bg-wash/[0.06]" onClick={() => merge(f.key)}>
                          <span className="text-sm text-ink">{f.label}</span>
                          <span className="text-xs text-muted">
                            {`{{${f.key}}}`} · e.g. {f.example}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {buttonForm && (
              <form
                className="flex flex-wrap items-end gap-2 border-b border-line bg-wash/[0.03] p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!buttonForm.label.trim() || !buttonForm.url.trim()) return;
                  block(SNIPPETS.button(buttonForm.label.trim(), buttonForm.url.trim()));
                  setButtonForm(null);
                }}
              >
                <label className="min-w-[140px] flex-1 text-xs">
                  <span className="mb-1 block text-muted">Button text</span>
                  <input className="input min-h-[36px]" autoFocus value={buttonForm.label} onChange={(e) => setButtonForm({ ...buttonForm, label: e.target.value })} placeholder="Start free" maxLength={40} />
                </label>
                <label className="min-w-[180px] flex-[2] text-xs">
                  <span className="mb-1 block text-muted">Opens</span>
                  <input className="input min-h-[36px]" value={buttonForm.url} onChange={(e) => setButtonForm({ ...buttonForm, url: e.target.value })} placeholder="/signup or https://…" />
                </label>
                <button type="submit" className="btn-primary min-h-[36px] text-sm">
                  Add button
                </button>
                <button type="button" className="btn-ghost min-h-[36px] text-sm" onClick={() => setButtonForm(null)}>
                  Cancel
                </button>
              </form>
            )}
            <textarea
              ref={bodyRef}
              aria-labelledby="body-label"
              value={value.body}
              onFocus={() => (lastField.current = "body")}
              onChange={(e) => set({ body: e.target.value })}
              rows={20}
              maxLength={50_000}
              spellCheck
              className="block min-h-[360px] w-full resize-y rounded-b-xl bg-transparent px-3 py-2.5 font-mono text-[13px] leading-relaxed text-ink focus:outline-none"
            />
          </div>
          <p className="mt-1.5 text-xs text-muted">
            ## heading · **bold** · [link](https://…) · - list · &gt; note · pictures and buttons from the toolbar. {"{{company|there}}"} uses &ldquo;there&rdquo; when a contact has no company name. The footer and unsubscribe link are added to every email.
          </p>
          {unknown.length > 0 && (
            <p className="mt-1 text-xs text-warning" role="alert">
              Unknown merge field{unknown.length > 1 ? "s" : ""}: {unknown.map((k) => `{{${k}}}`).join(", ")}. They will be left empty.
            </p>
          )}
        </div>
      </div>

      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2">
          <p className="flex-1 text-sm font-medium text-ink">Preview</p>
          <div className="flex rounded-lg bg-wash/[0.05] p-0.5 ring-1 ring-line" role="group" aria-label="Preview width">
            <button type="button" onClick={() => setView("desktop")} aria-pressed={view === "desktop"} className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs", view === "desktop" ? "bg-raised text-ink shadow-sm" : "text-muted")}>
              <Monitor className="h-3.5 w-3.5" /> Computer
            </button>
            <button type="button" onClick={() => setView("phone")} aria-pressed={view === "phone"} className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs", view === "phone" ? "bg-raised text-ink shadow-sm" : "text-muted")}>
              <Smartphone className="h-3.5 w-3.5" /> Phone
            </button>
          </div>
        </div>
        <div className="mb-2 rounded-xl border border-line bg-wash/[0.03] px-3 py-2 text-xs">
          <p className="truncate">
            <span className="font-semibold text-ink">{brand.productName}</span> <span className="text-muted">·</span> <span className="text-ink">{rendered.subject || "No subject yet"}</span>
          </p>
          {value.preheader ? <p className="truncate text-muted">{rendered.text.split("\n")[0]}</p> : null}
        </div>
        <div className={cn("mx-auto overflow-hidden rounded-2xl border border-line bg-[#f6efe2] transition-[max-width]", view === "phone" ? "max-w-[390px]" : "max-w-[680px]")}>
          <iframe
            ref={frameRef}
            title="Email preview"
            srcDoc={previewHtml}
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            onLoad={fitFrame}
            className="block w-full border-0"
            style={{ height: frameHeight }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">Shown with example values ({EXAMPLE_VALUES.company}). Each contact gets their own.</p>
      </div>

      <ImagePicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        onPick={(url, alt) => {
          if (picker === "hero") set({ heroImage: url });
          else block(SNIPPETS.image(url, alt));
        }}
      />
    </div>
  );
}

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-wash/[0.06] hover:text-ink">
      {children}
    </button>
  );
}
