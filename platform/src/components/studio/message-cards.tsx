"use client";

import { ChevronDown, CircleX, Clapperboard, Copy, Download, FastForward, FileText, Film, Heart, Layers, LoaderIcon, Music, Pencil, Plus, Repeat, RotateCcw, ScrollText, Sparkles, ThumbsDown, ThumbsUp, Trash2, Wand2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { BUILD_ON, buildOnActions, type BuildOnAction } from "@/lib/build-on";
import { formatKES } from "@/lib/money";
import { ASPECT_RATIOS, creditsFor, MODES, secondsLabel, type CustomerModel, type GenerationMode } from "@/lib/generation-models";
import { creditsToCents, VIDEO_MAX_SECONDS, VIDEO_MIN_SECONDS } from "@/lib/pricing";
import type { Pricing } from "@/lib/pricing";
import { CAMERA_MOVES, LANGUAGES, PLATFORM_PRESETS, SHOT_TYPES, STYLE_PRESETS, scriptText, type StudioChoices, type VideoScript } from "@/lib/prompt-recipes";
import { storyStylesFor } from "@/lib/story-styles";
import { IMPROVE_IDEAS } from "@/lib/studio-context";
import { DISLIKE_REASONS, LIKE_REASONS } from "@/lib/studio-feedback";
import { costOf } from "@/lib/studio-intent";
import { cn } from "@/lib/utils";

import type { AssetView, AttachedFile, Balances, FeedbackView, MessageView, QuoteMeta } from "./types";

/** The Studio's message bubbles and cards. Drawn for the dark chat band. */

/** Attached files as small chips: a thumbnail for pictures, an icon and length for clips and audio. */
export function AttachmentChips({ files, onRemove, className }: { files: AttachedFile[]; onRemove?: (id: string) => void; className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)} aria-label="Attached files">
      {files.map((f) => (
        <li key={f.id} className="flex max-w-[220px] items-center gap-1.5 rounded-full border border-wash/10 bg-wash/[0.06] py-0.5 pl-0.5 pr-2 text-xs text-ink/80">
          {f.kind === "IMAGE" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={f.url ?? `/api/studio/attachments/${f.id}`} alt="" className="h-6 w-6 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-wash/10" aria-hidden>
              {f.kind === "VIDEO" ? <Film className="h-3.5 w-3.5" /> : (f.kind as string) === "DOCUMENT" ? <FileText className="h-3.5 w-3.5" /> : <Music className="h-3.5 w-3.5" />}
            </span>
          )}
          <span className="min-w-0 truncate">{f.name}</span>
          {f.durationSeconds ? <span className="shrink-0 text-ink/50">{Math.round(f.durationSeconds)} s</span> : null}
          {onRemove && (
            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.id)} className="shrink-0 rounded-full p-0.5 text-ink/50 hover:text-ink">
              <X className="h-3 w-3" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function UserBubble({ text, files }: { text: string; files?: AttachedFile[] }) {
  return (
    <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-wash/[0.08] px-4 py-3 text-sm text-ink/90">
      {text}
      {files?.length ? <AttachmentChips files={files} className="mt-2" /> : null}
    </div>
  );
}

export function AssistantText({ text }: { text: string }) {
  return (
    <div className="max-w-[92%] whitespace-pre-line rounded-2xl rounded-bl-sm border border-wash/[0.08] bg-wash/[0.03] px-4 py-3 text-sm text-ink/80">
      {text}
    </div>
  );
}

/** The models a customer can pick for a mode, the default first. */
export function modelsFor(models: CustomerModel[], mode: GenerationMode): CustomerModel[] {
  return models
    .filter((m) => m.enabled && m.modes.includes(mode))
    .sort((a, b) => Number(b.defaultFor.includes(mode)) - Number(a.defaultFor.includes(mode)) || a.sortOrder - b.sortOrder);
}

/** Credits and shilling value of a quote on its model, matching what the server will charge. */
export function quoteCost(pricing: Pricing, models: CustomerModel[], meta: Pick<QuoteMeta, "mode" | "seconds" | "modelKey">) {
  const options = modelsFor(models, meta.mode);
  const model = options.find((m) => m.key === meta.modelKey) ?? options[0];
  if (!model) return { ...costOf(pricing, { mode: meta.mode, seconds: meta.seconds }), model: null };
  try {
    const credits = creditsFor(pricing, model, model, MODES[meta.mode].media === "IMAGE" ? undefined : (meta.seconds ?? undefined));
    return { credits, cents: creditsToCents(pricing, credits), model };
  } catch {
    return { ...costOf(pricing, { mode: meta.mode, seconds: meta.seconds }), model };
  }
}

const MODE_LABEL: Record<QuoteMeta["mode"], string> = {
  image: "Image",
  "image-edit": "Image from your pictures",
  video: "Video",
  animate: "Video from your picture",
  reference: "Video from your references",
  edit: "Change your video",
  extend: "Extend clip",
};

type QuotePatch = Partial<Pick<QuoteMeta, "seconds" | "aspectRatio" | "prompt" | "mode" | "modelKey">> & { choices?: StudioChoices; removeAttachment?: string };

const selectClass = "mt-1 min-h-[36px] w-full rounded-lg border border-wash/10 bg-wash/[0.06] px-2 text-sm text-ink";

function ChoiceSelect({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
  none = "Let the director choose",
}: {
  id: string;
  label: string;
  value: string | null | undefined;
  options: ReadonlyArray<{ key: string; label: string }>;
  disabled: boolean;
  onChange: (key: string | null) => void;
  /** The empty option's words */
  none?: string;
}) {
  return (
    <div>
      <label className="text-xs text-ink/50" htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} className={selectClass}>
        <option value="" className="bg-raised">{none}</option>
        {options.map((o) => (
          <option key={o.key} value={o.key} className="bg-raised">{o.label}</option>
        ))}
      </select>
    </div>
  );
}

/** Style, shot, camera, platform and things to leave out: short phrases the director builds the prompt around. */
function ChoicesPanel({ message, busy, onPatch }: { message: MessageView; busy: boolean; onPatch: (patch: QuotePatch) => void }) {
  const meta = message.meta!;
  const c = meta.choices ?? {};
  const isVideo = MODES[meta.mode].media === "VIDEO";
  const derived = meta.mode === "extend" || meta.mode === "edit" || (meta.mode === "animate" && !meta.attachments?.length);
  const [avoid, setAvoid] = useState(c.avoid ?? "");
  useEffect(() => setAvoid(c.avoid ?? ""), [c.avoid]);
  const set = (choices: StudioChoices) => onPatch({ choices });
  const id = (k: string) => `${k}-${message.id}`;
  const stories = storyStylesFor(isVideo ? "VIDEO" : "IMAGE");
  const storyOptions = stories.map((x) => ({ key: x.key, label: `${x.label} (${x.group.toLowerCase()})` }));
  const storyPick = stories.find((x) => x.key === c.story);

  return (
    <div className="mt-4 rounded-xl border border-wash/[0.08] bg-wash/[0.02] p-3">
      <p className="text-xs font-medium text-ink/70">Look and feel</p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {!derived && (
          <div className="sm:col-span-2">
            <ChoiceSelect
              id={id("story")}
              label="Story: how it is told"
              value={c.story}
              options={storyOptions}
              disabled={busy}
              none="Let the director pick a style that fits"
              onChange={(v) => set({ story: v as StudioChoices["story"] })}
            />
            {storyPick ? <p className="mt-1 text-xs text-ink/50">{storyPick.summary} In the spirit of {storyPick.inspiredBy}.</p> : null}
          </div>
        )}
        <ChoiceSelect id={id("style")} label="Style" value={c.style} options={STYLE_PRESETS} disabled={busy} onChange={(v) => set({ style: v as StudioChoices["style"] })} />
        <ChoiceSelect id={id("shot")} label="Shot" value={c.shot} options={SHOT_TYPES} disabled={busy} onChange={(v) => set({ shot: v as StudioChoices["shot"] })} />
        {isVideo && (
          <ChoiceSelect id={id("camera")} label="Camera" value={c.camera} options={CAMERA_MOVES} disabled={busy} onChange={(v) => set({ camera: v as StudioChoices["camera"] })} />
        )}
        {!derived && (
          <ChoiceSelect id={id("platform")} label="Made for" value={c.platform} options={PLATFORM_PRESETS} disabled={busy} onChange={(v) => set({ platform: v as StudioChoices["platform"] })} />
        )}
        <div className="sm:col-span-2">
          <ChoiceSelect
            id={id("language")}
            label={isVideo ? "Language of speech and on-screen words" : "Language of words in the picture"}
            value={c.language}
            options={LANGUAGES}
            disabled={busy}
            none="English (Kenyan), or the language you write in"
            onChange={(v) => set({ language: v as StudioChoices["language"] })}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="text-xs text-ink/50" htmlFor={id("avoid")}>Leave out</label>
          <input
            id={id("avoid")}
            className="mt-1 min-h-[36px] w-full rounded-lg border border-wash/10 bg-wash/[0.05] px-2 text-sm text-ink/90 focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={avoid}
            maxLength={300}
            disabled={busy}
            onChange={(e) => setAvoid(e.target.value)}
            onBlur={() => avoid.trim() !== (c.avoid ?? "") && set({ avoid: avoid.trim() || null })}
            placeholder="e.g. writing on the picture, plastic bags, dark backgrounds"
          />
        </div>
        <label className="flex items-start gap-2 text-xs text-ink/70 sm:col-span-2">
          <input type="checkbox" className="mt-0.5 accent-primary" checked={Boolean(c.exact)} disabled={busy} onChange={(e) => set({ exact: e.target.checked })} />
          <span>Use my exact words (skip the AI director)</span>
        </label>
      </div>
      <p className="mt-2 text-xs text-ink/40">
        {c.exact
          ? "Your words go to the model as written, with the brand, product and template details you picked."
          : "Before it is made, the AI director turns your words, brand, product and template into a detailed prompt for this model. It costs nothing, and the result shows what was sent."}
      </p>
    </div>
  );
}

export function QuoteCard({
  pricing,
  models,
  message,
  balances,
  onPatch,
  onGenerate,
  onBuy,
  producingOrder,
}: {
  pricing: Pricing;
  /** The enabled catalogue models (Platform admin → AI & credits) */
  models: CustomerModel[];
  message: MessageView;
  balances: Balances | null;
  onPatch: (patch: QuotePatch) => Promise<void>;
  onGenerate: () => Promise<void>;
  onBuy: (creditsShort: number) => void;
  producingOrder: string | null;
}) {
  const meta = message.meta!;
  // "Change it" opens with the earlier words ready to edit: the person only says what is different.
  const asksForChange = Boolean(meta.buildOn && BUILD_ON[meta.buildOn].asksForChange);
  const [editing, setEditing] = useState(asksForChange);
  const [draft, setDraft] = useState(meta.prompt);
  const [seconds, setSeconds] = useState(meta.seconds ?? 10);
  const [busy, setBusy] = useState(false);

  useEffect(() => setSeconds(meta.seconds ?? 10), [meta.seconds]);

  const isVideo = MODES[meta.mode].media === "VIDEO";
  const options = modelsFor(models, meta.mode);
  const cost = quoteCost(pricing, models, { mode: meta.mode, seconds: isVideo ? seconds : null, modelKey: meta.modelKey });
  const family = cost.model ? { seconds: cost.model.seconds, aspects: cost.model.aspects } : null;
  const rule = family?.seconds ?? { min: VIDEO_MIN_SECONDS, max: VIDEO_MAX_SECONDS };
  const range = "choices" in rule ? { min: VIDEO_MIN_SECONDS, max: VIDEO_MAX_SECONDS } : rule;
  const shapes = family?.aspects ?? (family ? null : ASPECT_RATIOS);
  const have = balances?.credits ?? 0;
  const short = balances !== null && !balances.unmetered && have < cost.credits;
  // Made from an earlier result: the kind is fixed. With attached files, Image or Video re-routes them.
  const derived = Boolean(meta.parentAssetId) || meta.mode === "extend" || (meta.mode === "animate" && !meta.attachments?.length);
  const fixedLength = meta.mode === "edit";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-wash/[0.1] bg-wash/[0.04] p-4 text-sm text-ink/80">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs uppercase tracking-wide text-ink/40">Quote</p>
        {!derived && (
          <div className="flex rounded-lg bg-wash/[0.06] p-0.5 text-xs" role="group" aria-label="Make an image or a video">
            {(["video", "image"] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={busy}
                onClick={() => (m === "video") !== isVideo && void run(() => onPatch({ mode: m }))}
                className={cn(
                  "min-h-[32px] rounded-md px-3",
                  (m === "video") === isVideo ? "bg-primary text-onprimary" : "text-ink/60 hover:text-ink",
                )}
                aria-pressed={(m === "video") === isVideo}
              >
                {m === "video" ? "Video" : "Image"}
              </button>
            ))}
          </div>
        )}
      </div>

      <p className="mt-2 text-ink/90">{message.body}</p>
      {meta.parentAssetId ? (
        <p className="mt-2 flex items-center gap-2 text-xs font-medium text-primary">
          {isVideo && meta.mode !== "animate" ? (
            <Film className="h-4 w-4" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/content/assets/${meta.parentAssetId}/file`} alt="" className="h-8 w-8 rounded-md object-cover" />
          )}
          {meta.buildOn ? BUILD_ON[meta.buildOn].label : MODE_LABEL[meta.mode]}: built on your earlier {meta.mode === "animate" || MODES[meta.mode].media === "IMAGE" ? "picture" : "clip"}
        </p>
      ) : (
        meta.mode !== "image" && meta.mode !== "video" && <p className="mt-1 text-xs font-medium text-primary">{MODE_LABEL[meta.mode]}</p>
      )}
      {meta.attachments?.length ? (
        <AttachmentChips files={meta.attachments} className="mt-3" onRemove={busy ? undefined : (id) => void run(() => onPatch({ removeAttachment: id }))} />
      ) : null}
      {(meta.refsNote || meta.routeNote || meta.fitNote) && (
        <p className="mt-2 text-xs text-ink/50">{[meta.refsNote, meta.routeNote, meta.fitNote].filter(Boolean).join(" ")}</p>
      )}
      {meta.script && (
        <details className="mt-3 rounded-lg border border-wash/[0.08] bg-wash/[0.02] p-2.5">
          <summary className="cursor-pointer text-xs font-medium text-ink/70">
            Follows your script{meta.script.title ? `: ${meta.script.title}` : ""} ({meta.script.scenes.length} scene{meta.script.scenes.length === 1 ? "" : "s"})
          </summary>
          <p className="mt-2 whitespace-pre-line text-xs text-ink/70">{scriptText(meta.script)}</p>
        </details>
      )}

      {editing ? (
        <div className="mt-3">
          {asksForChange && <p className="mb-1 text-xs text-ink/60">Say what to change. Everything you do not mention stays the same.</p>}
          <label className="sr-only" htmlFor={`prompt-${message.id}`}>Prompt</label>
          <textarea
            id={`prompt-${message.id}`}
            className="min-h-[88px] w-full rounded-lg border border-wash/10 bg-wash/[0.05] p-3 text-sm text-ink/90 focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={2000}
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="min-h-[36px] rounded-lg bg-primary px-3 text-xs font-medium text-onprimary"
              disabled={busy || draft.trim().length < 3}
              onClick={() => void run(async () => {
                await onPatch({ prompt: draft });
                setEditing(false);
              })}
            >
              Save prompt
            </button>
            <button type="button" className="min-h-[36px] rounded-lg px-3 text-xs text-ink/60" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-ink/60">
          &ldquo;{meta.prompt}&rdquo;{" "}
          <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary" onClick={() => setEditing(true)}>
            <Pencil className="h-3 w-3" /> Edit
          </button>
        </p>
      )}

      {meta.using && (meta.using.labels.length > 0 || meta.using.start) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" aria-label="What this uses">
          {meta.using.labels.map((l) => (
            <span key={l} className="rounded-full border border-wash/10 bg-wash/[0.06] px-2.5 py-1 text-ink/70">{l}</span>
          ))}
          {meta.using.start && (
            <span className="flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 py-0.5 pl-0.5 pr-3 text-ink/80">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={meta.using.start.thumb} alt="" className="h-6 w-6 rounded-full object-cover" />
              {isVideo && meta.mode !== "extend" ? `Video starts from ${meta.using.start.label}` : "Picture used for video only"}
            </span>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {options.length > 0 && (
          <div className="sm:col-span-2">
            <label className="text-xs text-ink/50" htmlFor={`model-${message.id}`}>Model</label>
            {options.length > 1 ? (
              <select
                id={`model-${message.id}`}
                value={cost.model?.key ?? ""}
                disabled={busy}
                onChange={(e) => void run(() => onPatch({ modelKey: e.target.value }))}
                className="mt-1 min-h-[36px] w-full rounded-lg border border-wash/10 bg-wash/[0.06] px-2 text-sm text-ink"
              >
                {options.map((m) => (
                  <option key={m.key} value={m.key} className="bg-raised">
                    {m.label}
                    {m.description ? ` · ${m.description}` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <p id={`model-${message.id}`} className="mt-1 text-sm text-ink/80">
                {options[0]!.label}
                {options[0]!.description ? <span className="text-ink/50"> · {options[0]!.description}</span> : null}
              </p>
            )}
          </div>
        )}
        {fixedLength ? (
          <div>
            <p className="text-xs text-ink/50">Length</p>
            <p className="mt-1 text-sm text-ink/80">{meta.seconds} s, the length of your clip</p>
          </div>
        ) : isVideo && "choices" in rule ? (
          <div>
            <p className="text-xs text-ink/50" id={`secs-${message.id}`}>Length</p>
            <div className="mt-1 flex gap-1" role="group" aria-labelledby={`secs-${message.id}`}>
              {rule.choices.map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={busy}
                  aria-pressed={seconds === c}
                  onClick={() => c !== meta.seconds && void run(() => onPatch({ seconds: c }))}
                  className={cn("min-h-[36px] rounded-lg px-3 text-sm", seconds === c ? "bg-primary text-onprimary" : "bg-wash/[0.06] text-ink/70 hover:text-ink")}
                >
                  {c} s
                </button>
              ))}
            </div>
          </div>
        ) : isVideo ? (
          <div>
            <label className="text-xs text-ink/50" htmlFor={`secs-${message.id}`}>
              Length: <span className="font-medium text-ink">{seconds} s</span>
              {family ? <span className="text-ink/40"> ({secondsLabel(rule)})</span> : null}
            </label>
            <input
              id={`secs-${message.id}`}
              type="range"
              min={range.min}
              max={range.max}
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
              onPointerUp={() => seconds !== meta.seconds && void run(() => onPatch({ seconds }))}
              onKeyUp={() => seconds !== meta.seconds && void run(() => onPatch({ seconds }))}
              className="w-full accent-primary"
            />
          </div>
        ) : null}
        {meta.mode !== "animate" && meta.mode !== "extend" && meta.mode !== "edit" && (
          <div>
            <label className="text-xs text-ink/50" htmlFor={`ar-${message.id}`}>Shape</label>
            {shapes ? (
              <select
                id={`ar-${message.id}`}
                value={meta.aspectRatio}
                disabled={busy}
                onChange={(e) => void run(() => onPatch({ aspectRatio: e.target.value }))}
                className="mt-1 min-h-[36px] w-full rounded-lg border border-wash/10 bg-wash/[0.06] px-2 text-sm text-ink"
              >
                {shapes.map((r) => (
                  <option key={r} value={r} className="bg-raised">
                    {r}
                  </option>
                ))}
              </select>
            ) : (
              <p id={`ar-${message.id}`} className="mt-1 text-sm text-ink/60">Set by the model</p>
            )}
          </div>
        )}
      </div>

      <ChoicesPanel message={message} busy={busy} onPatch={(p) => void run(() => onPatch(p))} />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary/20 px-3 py-1 text-xs text-primary">
          {cost.credits} credits
        </span>
        <span className="rounded-full bg-wash/[0.08] px-3 py-1 text-xs text-ink/80">{formatKES(cost.cents)} value</span>
        {balances?.unmetered && <span className="text-xs text-ink/40">Not charged on your plan</span>}
        {producingOrder && <span className="text-xs text-warning">For order {producingOrder}</span>}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {short ? (
          <button
            type="button"
            onClick={() => onBuy(cost.credits - have)}
            className="min-h-[40px] rounded-lg bg-primary px-4 text-sm font-medium text-onprimary hover:bg-primary/90"
          >
            Top up {cost.credits - have} more credits to generate
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(async () => {
              // Words typed but not saved are what the person means: save them, then generate.
              if (editing && draft.trim() !== meta.prompt && draft.trim().length >= 3) {
                await onPatch({ prompt: draft });
                setEditing(false);
              }
              await onGenerate();
            })}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-onprimary hover:bg-primary/90 disabled:opacity-60"
          >
            {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Generate
          </button>
        )}
      </div>

    </div>
  );
}

const fieldClass = "w-full rounded-lg border border-wash/10 bg-wash/[0.05] px-2 py-1.5 text-sm text-ink/90 focus:outline-none focus:ring-2 focus:ring-primary/40";
const secs = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** A script's scenes, read-only or with every word editable (times stay as written). */
function ScriptScenes({ script, editing, onChange }: { script: VideoScript; editing: boolean; onChange: (next: VideoScript) => void }) {
  const setScene = (i: number, patch: Partial<VideoScript["scenes"][number]>) => onChange({ ...script, scenes: script.scenes.map((sc, j) => (j === i ? { ...sc, ...patch } : sc)) });
  return (
    <ol className="mt-3 space-y-3">
      {script.scenes.map((sc, i) => (
        <li key={i} className="rounded-xl border border-wash/[0.08] bg-wash/[0.02] p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-ink/40">
            Scene {i + 1} · {secs(sc.start)}–{secs(sc.end)} s
          </p>
          {editing ? (
            <div className="mt-2 space-y-2">
              <label className="block text-xs text-ink/50">
                What we see
                <textarea className={cn(fieldClass, "mt-1 min-h-[60px]")} value={sc.visual} maxLength={600} onChange={(e) => setScene(i, { visual: e.target.value })} />
              </label>
              {(sc.dialogue ?? []).map((d, k) => (
                <div key={k} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    aria-label={`Scene ${i + 1} speaker ${k + 1}`}
                    className={cn(fieldClass, "sm:w-32")}
                    value={d.speaker}
                    maxLength={60}
                    onChange={(e) => setScene(i, { dialogue: sc.dialogue.map((x, j) => (j === k ? { ...x, speaker: e.target.value } : x)) })}
                  />
                  <input
                    aria-label={`Scene ${i + 1} line ${k + 1}`}
                    className={fieldClass}
                    value={d.line}
                    maxLength={300}
                    onChange={(e) => setScene(i, { dialogue: sc.dialogue.map((x, j) => (j === k ? { ...x, line: e.target.value } : x)) })}
                  />
                  <button type="button" aria-label="Remove this line" className="rounded-lg p-1.5 text-ink/50 hover:text-danger" onClick={() => setScene(i, { dialogue: sc.dialogue.filter((_, j) => j !== k) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {(sc.dialogue ?? []).length < 6 && (
                <button type="button" className="inline-flex items-center gap-1 text-xs text-primary" onClick={() => setScene(i, { dialogue: [...(sc.dialogue ?? []), { speaker: "Speaker", line: "" }] })}>
                  <Plus className="h-3 w-3" /> Add a line
                </button>
              )}
              <label className="block text-xs text-ink/50">
                Voice-over
                <input className={cn(fieldClass, "mt-1")} value={sc.voiceover ?? ""} maxLength={400} onChange={(e) => setScene(i, { voiceover: e.target.value || null })} />
              </label>
              <label className="block text-xs text-ink/50">
                Sound
                <input className={cn(fieldClass, "mt-1")} value={sc.sfx ?? ""} maxLength={200} onChange={(e) => setScene(i, { sfx: e.target.value || null })} />
              </label>
              <label className="block text-xs text-ink/50">
                Words on screen (one per line, spelled exactly as they should appear)
                <textarea
                  className={cn(fieldClass, "mt-1 min-h-[52px]")}
                  value={(sc.onScreenText ?? []).join(NEWLINE)}
                  onChange={(e) => setScene(i, { onScreenText: e.target.value.split(NEWLINE).map((t) => t.slice(0, 120)).slice(0, 6) })}
                />
              </label>
            </div>
          ) : (
            <div className="mt-1.5 space-y-1 text-sm">
              <p className="text-ink/85">{sc.visual}</p>
              {(sc.dialogue ?? []).map((d, k) => (
                <p key={k} className="text-ink/75">
                  <span className="font-medium text-ink/90">{d.speaker}:</span> &ldquo;{d.line}&rdquo;
                </p>
              ))}
              {sc.voiceover && (
                <p className="text-ink/75">
                  <span className="font-medium text-ink/90">Voice-over:</span> &ldquo;{sc.voiceover}&rdquo;
                </p>
              )}
              {sc.sfx && <p className="text-xs text-ink/50">Sound: {sc.sfx}</p>}
              {sc.onScreenText?.length ? (
                <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Words on screen">
                  {sc.onScreenText.map((t) => (
                    <span key={t} className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-ink">
                      {t}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

const NEWLINE = String.fromCharCode(10);

/** Blank lines and words left empty while editing are dropped before a script is sent. */
function tidyScript(s: VideoScript): VideoScript {
  return {
    ...s,
    scenes: s.scenes.map((sc) => ({
      ...sc,
      dialogue: (sc.dialogue ?? []).filter((d) => d.line.trim()),
      onScreenText: (sc.onScreenText ?? []).map((t) => t.trim()).filter(Boolean),
    })),
  };
}

/** A script from /script: read it, correct any words, then make the video from it (the quote shows the cost). */
export function ScriptCard({ message, onMake }: { message: MessageView; onMake: (edited?: VideoScript) => Promise<void> }) {
  const original = message.meta?.script ?? null;
  const [script, setScript] = useState<VideoScript | null>(original);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setScript(original), [original]);
  if (message.meta?.pending) {
    return (
      <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-wash/[0.1] bg-wash/[0.04] p-4 text-sm text-ink/80" role="status">
        <p className="flex items-center gap-2 text-ink/90">
          <LoaderIcon className="h-4 w-4 animate-spin" /> Writing the script…
        </p>
        <p className="mt-1 text-xs text-ink/50">The director is writing the scenes, lines and on-screen words. This usually takes about a minute, and it is free.</p>
      </div>
    );
  }
  if (!original || !script) return <AssistantText text={message.body} />;
  const changed = JSON.stringify(tidyScript(script)) !== JSON.stringify(tidyScript(original));
  const total = Math.ceil(Math.max(...script.scenes.map((s) => s.end)));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(scriptText(tidyScript(script)));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };
  const make = async () => {
    setBusy(true);
    try {
      await onMake(changed ? tidyScript(script) : undefined);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-wash/[0.1] bg-wash/[0.04] p-4 text-sm text-ink/80">
      <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-ink/40">
        <ScrollText className="h-3.5 w-3.5" /> Script · {total} s
      </p>
      {script.title && <p className="mt-1.5 font-medium text-ink">{script.title}</p>}
      <ScriptScenes script={script} editing={editing} onChange={setScript} />
      {editing ? (
        <label className="mt-3 block text-xs text-ink/50">
          Tagline
          <input className={cn(fieldClass, "mt-1")} value={script.tagline ?? ""} maxLength={160} onChange={(e) => setScript({ ...script, tagline: e.target.value || null })} />
        </label>
      ) : script.tagline ? (
        <p className="mt-3 text-ink/85">
          <span className="font-medium">Tagline:</span> &ldquo;{script.tagline}&rdquo;
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void make()}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-onprimary hover:bg-primary/90 disabled:opacity-60"
        >
          {busy ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Clapperboard className="h-4 w-4" />}
          Make this video
        </button>
        <button type="button" disabled={busy} aria-pressed={editing} onClick={() => setEditing((v) => !v)} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
          <Pencil className="h-3.5 w-3.5" /> {editing ? "Done editing" : "Edit words"}
        </button>
        <button type="button" onClick={() => void copy()} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
          <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-2 text-xs text-ink/40">Writing scripts is free. The video quote shows the credits before anything is made.</p>
    </div>
  );
}

function useElapsed(since: string, active: boolean): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  const s = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

const SOURCE_LABEL: Record<string, string> = {
  director: "Written by the AI director from your words, brand and choices",
  composed: "Your words with the brand, product and template details",
  exact: "Your exact words",
};

/** What was actually sent to the model, with copy and reuse. */
function SentPrompt({ asset, onReuse }: { asset: AssetView; onReuse?: (text: string) => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asset.prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };
  return (
    <div className="border-t border-wash/[0.06] p-3">
      <p className="text-xs text-ink/50">{asset.promptSource ? SOURCE_LABEL[asset.promptSource] : "The prompt is being prepared"}</p>
      <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink/80">{asset.prompt}</p>
      {asset.userPrompt && asset.userPrompt !== asset.prompt && (
        <p className="mt-2 text-xs text-ink/40">You asked for: &ldquo;{asset.userPrompt}&rdquo;</p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs text-ink/80 hover:bg-wash/[0.06]">
          <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
        </button>
        {onReuse && (
          <button type="button" onClick={() => onReuse(asset.prompt)} className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs text-ink/80 hover:bg-wash/[0.06]">
            <Pencil className="h-3.5 w-3.5" /> Start a new request from it
          </button>
        )}
      </div>
    </div>
  );
}

/** Thumbs up or down with a reason, and Keep. What people say teaches the Studio about the brand. */
function FeedbackBar({ initial, onFeedback }: { initial: FeedbackView | null; onFeedback: (input: Partial<FeedbackView>) => Promise<FeedbackView | null> }) {
  const [fb, setFb] = useState<FeedbackView>(initial ?? { rating: null, reasons: [], kept: false });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (initial) setFb(initial);
  }, [initial]);
  const save = async (input: Partial<FeedbackView>) => {
    const before = fb;
    setFb({ ...fb, ...input, ...(input.rating !== undefined && input.reasons === undefined ? { reasons: [] } : {}) });
    setSaving(true);
    try {
      const saved = await onFeedback(input);
      if (saved) setFb(saved);
      else setFb(before);
    } finally {
      setSaving(false);
    }
  };
  const reasons = fb.rating === "UP" ? LIKE_REASONS : fb.rating === "DOWN" ? DISLIKE_REASONS : [];
  const toggleReason = (r: string) => void save({ reasons: fb.reasons.includes(r) ? fb.reasons.filter((x) => x !== r) : [...fb.reasons, r] });
  const btn = "inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs hover:bg-wash/[0.06] disabled:opacity-60";

  return (
    <div className="border-t border-wash/[0.06] px-3 py-2">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-ink/40">How is it?</span>
        <button type="button" disabled={saving} aria-pressed={fb.rating === "UP"} aria-label="Good" onClick={() => void save({ rating: fb.rating === "UP" ? null : "UP" })} className={cn(btn, fb.rating === "UP" ? "text-success" : "text-ink/70")}>
          <ThumbsUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" disabled={saving} aria-pressed={fb.rating === "DOWN"} aria-label="Not right" onClick={() => void save({ rating: fb.rating === "DOWN" ? null : "DOWN" })} className={cn(btn, fb.rating === "DOWN" ? "text-danger" : "text-ink/70")}>
          <ThumbsDown className="h-3.5 w-3.5" />
        </button>
        <button type="button" disabled={saving} aria-pressed={fb.kept} onClick={() => void save({ kept: !fb.kept })} className={cn(btn, fb.kept ? "text-primary" : "text-ink/70")}>
          <Heart className={cn("h-3.5 w-3.5", fb.kept && "fill-current")} /> {fb.kept ? "Kept" : "Keep"}
        </button>
      </div>
      {reasons.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label={fb.rating === "UP" ? "What works" : "What is wrong"}>
          {reasons.map((r) => (
            <button
              key={r}
              type="button"
              disabled={saving}
              aria-pressed={fb.reasons.includes(r)}
              onClick={() => toggleReason(r)}
              className={cn("rounded-full border px-2.5 py-1 text-xs", fb.reasons.includes(r) ? "border-primary/60 bg-primary/15 text-ink" : "border-wash/10 text-ink/60 hover:text-ink")}
            >
              {r}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function GenerationCard({
  asset,
  feedback,
  onDerive,
  unavailable = [],
  onAgain,
  onImprove,
  onAutomate,
  onFeedback,
  onReuse,
  onMediaLoaded,
}: {
  asset: AssetView;
  /** The signed-in person's feedback on it */
  feedback?: FeedbackView | null;
  /** "Build on this": a new quote that starts from this result */
  onDerive: (action: BuildOnAction) => Promise<void>;
  /** Kinds the generation service in use does not make right now */
  unavailable?: readonly GenerationMode[];
  onAgain: () => Promise<void>;
  /** Makes a new quote from this result with the person's suggestions added */
  onImprove?: (suggestions: string) => Promise<void>;
  /** Opens Autopilot set up from this result */
  onAutomate?: () => void;
  /** Saves thumbs, reasons or Keep; resolves to what was stored (null on failure) */
  onFeedback?: (input: Partial<FeedbackView>) => Promise<FeedbackView | null>;
  /** Puts text into the composer */
  onReuse?: (text: string) => void;
  onMediaLoaded?: () => void;
}) {
  const elapsed = useElapsed(asset.createdAt, asset.status === "GENERATING");
  const [busy, setBusy] = useState(false);
  const [improving, setImproving] = useState(false);
  const [building, setBuilding] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showScript, setShowScript] = useState(false);
  const [suggestion, setSuggestion] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const isVideo = asset.mediaType === "VIDEO";

  return (
    <div className="max-w-[92%] overflow-hidden rounded-2xl rounded-bl-sm border border-wash/[0.1] bg-wash/[0.04] text-sm text-ink/80">
      {asset.status === "GENERATING" && (
        <div className="flex aspect-video items-center justify-center bg-gradient-to-br from-primary/10 via-warning/5 to-danger/10">
          <div className="text-center" role="status">
            <LoaderIcon className="mx-auto h-6 w-6 animate-spin text-ink/70" />
            <p className="mt-3 text-ink/80">
              {asset.stage === "queued"
                ? "In the queue"
                : asset.stage === "starting"
                  ? "Starting…"
                  : `Generating ${isVideo ? `a ${asset.durationSeconds ?? ""}-second video` : "an image"}…`}
            </p>
            <p className="mt-1 text-xs text-ink/40">
              {asset.stage === "queued"
                ? `${elapsed} so far. It starts as soon as a slot is free; many people are generating right now.`
                : `${elapsed} so far. ${isVideo ? "Videos take a few minutes." : ""}`}{" "}
              You can leave this page.
            </p>
          </div>
        </div>
      )}

      {asset.status === "READY" && asset.fileUrl && (
        isVideo ? (
          <video
            src={asset.fileUrl}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={onMediaLoaded}
            className="max-h-[60vh] w-full bg-black"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.fileUrl} alt={asset.prompt} onLoad={onMediaLoaded} className="max-h-[60vh] w-full bg-black object-contain" />
        )
      )}

      {asset.status === "FAILED" && (
        <div className="flex items-start gap-3 p-4">
          <CircleX className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
          <div>
            <p className="text-ink/90">This one did not work.</p>
            <p className="mt-1 text-ink/60">{asset.error ?? "The generation failed."}</p>
            {asset.tokensCharged > 0 && <p className="mt-1 text-xs text-ink/40">Its credits were returned to your credit balance.</p>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-wash/[0.06] p-3">
        <span className="mr-auto line-clamp-1 text-xs text-ink/40">
          {isVideo ? `${asset.durationSeconds ?? "?"} s video` : "Image"}
          {asset.aspectRatio ? `, ${asset.aspectRatio}` : ""}
          {asset.tokensCharged > 0 ? `, ${asset.tokensCharged} credits` : ""}
        </span>
        {asset.status === "READY" && asset.fileUrl && (
          <a
            href={`${asset.fileUrl}?download=1`}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]"
          >
            <Download className="h-3.5 w-3.5" /> Download
          </a>
        )}
        {asset.status === "READY" && asset.canDerive && (
          <button
            type="button"
            disabled={busy}
            aria-expanded={building}
            onClick={() => setBuilding((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-primary/15 px-3 text-xs font-medium text-ink hover:bg-primary/25"
          >
            <Layers className="h-3.5 w-3.5" /> Build on this <ChevronDown className={cn("h-3 w-3 transition-transform", building && "rotate-180")} />
          </button>
        )}
        {asset.status === "READY" && onImprove && (
          <button type="button" disabled={busy} aria-expanded={improving} onClick={() => setImproving((v) => !v)} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
            <Sparkles className="h-3.5 w-3.5" /> Improve
          </button>
        )}
        {asset.status === "READY" && onAutomate && (
          <button type="button" disabled={busy} onClick={onAutomate} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
            <Repeat className="h-3.5 w-3.5" /> Make this automatic
          </button>
        )}
        {asset.status !== "GENERATING" && (
          <button type="button" disabled={busy} onClick={() => void run(onAgain)} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
            <RotateCcw className="h-3.5 w-3.5" /> {asset.status === "FAILED" ? "Try again" : "Another take"}
          </button>
        )}
        <button type="button" aria-expanded={showPrompt} onClick={() => setShowPrompt((v) => !v)} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
          <FileText className="h-3.5 w-3.5" /> Prompt we sent
        </button>
        {asset.script && (
          <button type="button" aria-expanded={showScript} onClick={() => setShowScript((v) => !v)} className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-xs text-ink/80 hover:bg-wash/[0.06]">
            <ScrollText className="h-3.5 w-3.5" /> Script
          </button>
        )}
      </div>

      {building && asset.canDerive && (
        <div className="border-t border-wash/[0.06] p-3" role="group" aria-label="Build on this">
          <p className="text-xs text-ink/60">Start something new from this {isVideo ? "clip" : "picture"}. Its words, brand and characters come along; you see the price before anything is charged.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {buildOnActions(asset.mediaType).map((action) => {
              const spec = BUILD_ON[action];
              const off = unavailable.includes(spec.mode);
              const Icon = action === "animate" ? Wand2 : action === "extend" ? FastForward : action === "variation" ? Copy : Pencil;
              return (
                <button
                  key={action}
                  type="button"
                  disabled={busy || off}
                  onClick={() => void run(async () => {
                    await onDerive(action);
                    setBuilding(false);
                  })}
                  className="rounded-xl border border-wash/10 p-3 text-left hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium text-ink"><Icon className="h-4 w-4" /> {spec.label}</span>
                  <span className="mt-0.5 block text-xs text-ink/50">{off ? "Not available right now" : spec.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showPrompt && <SentPrompt asset={asset} onReuse={onReuse} />}
      {showScript && asset.script && (
        <div className="border-t border-wash/[0.06] p-3">
          <p className="text-xs text-ink/50">The scenes, lines and on-screen words this video was made from.</p>
          <ScriptScenes script={asset.script} editing={false} onChange={() => undefined} />
        </div>
      )}
      {asset.status === "READY" && onFeedback && <FeedbackBar initial={feedback ?? null} onFeedback={onFeedback} />}

      {improving && onImprove && (
        <div className="border-t border-wash/[0.06] p-3">
          <p className="text-xs text-ink/60">What should be different? Tap ideas or write your own. You see the new price before anything is charged.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {IMPROVE_IDEAS.map((idea) => (
              <button
                key={idea}
                type="button"
                className="rounded-full border border-wash/10 px-2.5 py-1 text-xs text-ink/70 hover:border-primary/50 hover:text-ink"
                onClick={() => setSuggestion((s) => (s.toLowerCase().includes(idea.toLowerCase()) ? s : `${s}${s.trim() ? ", " : ""}${idea.toLowerCase()}`))}
              >
                + {idea}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor={`improve-${asset.id}`}>Suggestions</label>
          <textarea
            id={`improve-${asset.id}`}
            className="mt-2 min-h-[64px] w-full rounded-lg border border-wash/10 bg-wash/[0.05] p-2 text-sm text-ink/90 focus:outline-none focus:ring-2 focus:ring-primary/40"
            value={suggestion}
            maxLength={500}
            onChange={(e) => setSuggestion(e.target.value)}
            placeholder="e.g. warmer light, slower camera, show the price tag"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="min-h-[36px] rounded-lg bg-primary px-3 text-xs font-medium text-onprimary disabled:opacity-50"
              disabled={busy || suggestion.trim().length < 3}
              onClick={() => void run(async () => {
                await onImprove(suggestion);
                setSuggestion("");
                setImproving(false);
              })}
            >
              Make a new quote
            </button>
            <button type="button" className="min-h-[36px] rounded-lg px-3 text-xs text-ink/60" onClick={() => setImproving(false)}>Cancel</button>
          </div>
        </div>
      )}

    </div>
  );
}
