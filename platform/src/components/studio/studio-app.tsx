"use client";

import { Archive, ArchiveRestore, Check, Coins, FolderOpen, Library, LoaderIcon, Paperclip, Pencil, Plus, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { callApi } from "@/components/landing/order-events";
import { STUDIO_COMMANDS } from "@/components/landing/studio-demo";
import { AnimatedAIChat, type AnimatedAIChatHandle } from "@/components/ui/animated-ai-chat";

import { ContextBar, type ContextOptions, type StudioContext } from "./context-bar";
import { formatKES } from "@/lib/money";
import type { BuildOnAction } from "@/lib/build-on";
import type { CustomerModel, GenerationMode } from "@/lib/generation-models";
import type { Pricing } from "@/lib/pricing";
import { friendlyStatus } from "@/lib/friendly-errors";
import { takeShared } from "@/lib/pwa-client";
import { interpret } from "@/lib/studio-intent";
import { ATTACHMENT_ACCEPT, countAttachments, MAX_ATTACHMENTS, routeMode } from "@/lib/studio-routing";
import { cn } from "@/lib/utils";

import { BuyCredits } from "./buy-credits";
import { AssistantText, AttachmentChips, GenerationCard, QuoteCard, quoteCost, ScriptCard, UserBubble } from "./message-cards";
import type { StudioChoices, VideoScript } from "@/lib/prompt-recipes";

import type { AttachedFile, Balances, FeedbackView, MessageView, QuoteMeta, ThreadDetail, ThreadSummary } from "./types";

/** A context-bar value from a link or a project's saved context; anything missing is empty. */
function contextFrom(c: Partial<StudioContext> | null | undefined): StudioContext {
  return {
    templateId: c?.templateId ?? null,
    characterIds: c?.characterIds ?? [],
    campaignId: c?.campaignId ?? null,
    brandId: c?.brandId ?? null,
    productId: c?.productId ?? null,
    ...(c?.startImage !== undefined ? { startImage: c.startImage } : {}),
  };
}

/**
 * The Video Studio: projects on the left, the chat in the middle, credits up
 * top. Every action is a small API call (src/app/api/studio/**); generations
 * run on the worker, so cards poll until their asset is READY or FAILED.
 */
export function StudioApp({
  initialThreads,
  initialDetail,
  initialBalances,
  pricing,
  models,
  canBuy,
  initialDraft,
  contextOptions,
  initialContext,
  canAutomate,
  shared,
  startNew,
  unavailableModes = [],
}: {
  initialThreads: ThreadSummary[];
  initialDetail: ThreadDetail | null;
  initialBalances: Balances;
  /** The price list in force, so quotes here match what the server charges */
  pricing: Pricing;
  /** The enabled models customers can pick (Platform admin → AI & credits) */
  models: CustomerModel[];
  canBuy: boolean;
  /** Text carried over from the dashboard's prompt bar, placed in the composer (not sent). */
  initialDraft?: string;
  /** Templates, characters and campaigns the prompt can draw on */
  contextOptions?: ContextOptions;
  initialContext?: Partial<StudioContext>;
  /** The person may set up Autopilot (permission and module) */
  canAutomate?: boolean;
  /** ?shared=…: files shared to the installed app ("1" waiting, "unavailable" or "failed") */
  shared?: string;
  /** ?new=1 (the home-screen shortcut): open a fresh project */
  startNew?: boolean;
  /** Kinds of generation the service in use does not make right now ("Build on this" shows them as unavailable) */
  unavailableModes?: GenerationMode[];
}) {
  const router = useRouter();
  const [threads, setThreads] = useState(initialThreads);
  const [detail, setDetail] = useState<ThreadDetail | null>(initialDetail);
  const [balances, setBalances] = useState<Balances>(initialBalances);
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [buyOpen, setBuyOpen] = useState(false);
  const [buyNeed, setBuyNeed] = useState<number | null>(null);
  const [draft, setDraft] = useState(initialDraft ?? "");
  // Pickers from the link (a brand page's "Make something") win; otherwise the project's last ones come back.
  const [ctx, setCtx] = useState<StudioContext>(() => {
    const fromLink = initialContext && Object.values(initialContext).some((v) => (Array.isArray(v) ? v.length > 0 : v));
    return contextFrom(fromLink ? initialContext : (initialDetail?.context ?? undefined));
  });
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const chatRef = useRef<AnimatedAIChatHandle>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Files attached to the next message: uploaded to the project at once, sent by id with the message.
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeId = detail?.thread.id ?? null;
  const messages = detail?.messages ?? [];

  const loadThreads = useCallback(async (archived: boolean, q: string) => {
    const params = new URLSearchParams();
    if (archived) params.set("archived", "1");
    if (q) params.set("q", q);
    const r = await callApi<ThreadSummary[]>(`/api/studio/threads?${params}`);
    if (r.data) setThreads(r.data);
  }, []);

  const refreshBalances = useCallback(async () => {
    const r = await callApi<{ balance: Balances }>("/api/billing/wallet");
    if (r.data) setBalances(r.data.balance);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void loadThreads(showArchived, query.trim()), 250);
    return () => clearTimeout(t);
  }, [showArchived, query, loadThreads]);

  // Keep the conversation pinned to its newest message. Only the message list
  // scrolls; the page itself never jumps.
  const scrollToEnd = useCallback((smooth = true) => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  useEffect(() => scrollToEnd(false), [activeId, scrollToEnd]);
  useEffect(() => scrollToEnd(), [messages.length, scrollToEnd]);
  const onMediaLoaded = useCallback(() => {
    const el = listRef.current;
    // Follow new media only if the reader is already near the bottom.
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 400) scrollToEnd();
  }, [scrollToEnd]);

  // Poll generations that are still running.
  // Scripts the worker is still writing are followed the same way.
  const running = useMemo(() => messages.filter((m) => m.asset?.status === "GENERATING" || (m.kind === "SCRIPT" && m.meta?.pending)).map((m) => m.id), [messages]);
  useEffect(() => {
    if (running.length === 0) return;
    const t = setInterval(async () => {
      if (document.hidden) return; // nobody is looking; catch up when the tab returns
      const updates = await Promise.all(running.map((id) => callApi<MessageView>(`/api/studio/messages/${id}`)));
      const byId = new Map(updates.filter((u) => u.data).map((u) => [u.data!.id, u.data!]));
      setDetail((d) => (d ? { ...d, messages: d.messages.map((m) => byId.get(m.id) ?? m) } : d));
      // A failure refunds credits; refresh the chip (and the project counts) when anything finishes.
      if ([...byId.values()].some((m) => m.asset && m.asset.status !== "GENERATING")) {
        void refreshBalances();
        void loadThreads(showArchived, query.trim());
      }
    }, 4000);
    return () => clearInterval(t);
  }, [running, refreshBalances, loadThreads, showArchived, query]);

  const openThread = async (id: string) => {
    setError(null);
    const r = await callApi<ThreadDetail>(`/api/studio/threads/${id}`);
    if (r.error) {
      setError(r.error);
      return;
    }
    setDetail(r.data!);
    if (r.data!.context) setCtx(contextFrom(r.data!.context));
    setFiles([]); // attachments belong to the project they were added to
    setProjectsOpen(false);
    router.replace(`/content?project=${id}`, { scroll: false });
  };

  const newThread = async (): Promise<string | null> => {
    const r = await callApi<{ id: string; title: string }>("/api/studio/threads", { method: "POST", body: JSON.stringify({}) });
    if (r.error) {
      setError(r.error);
      return null;
    }
    setDetail({ thread: { id: r.data!.id, title: r.data!.title, archived: false }, order: null, messages: [] });
    setFiles([]);
    setThreads((prev) => [{ id: r.data!.id, title: r.data!.title, updatedAt: new Date().toISOString(), archived: false, clips: 0 }, ...prev]);
    setProjectsOpen(false);
    router.replace(`/content?project=${r.data!.id}`, { scroll: false });
    chatRef.current?.focus();
    return r.data!.id;
  };

  const appendMessages = (list: MessageView[]) =>
    setDetail((d) => (d ? { ...d, messages: [...d.messages, ...list] } : d));

  const replaceMessage = (m: MessageView) =>
    setDetail((d) => (d ? { ...d, messages: d.messages.map((x) => (x.id === m.id ? m : x)) } : d));

  const send = async (text: string) => {
    setError(null);
    const threadId = activeId ?? (await newThread());
    if (!threadId) throw new Error("no project");
    const r = await callApi<MessageView[]>(`/api/studio/threads/${threadId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        text,
        templateId: ctx.templateId,
        characterIds: ctx.characterIds,
        campaignId: ctx.campaignId,
        brandId: ctx.brandId,
        productId: ctx.productId,
        // undefined (never chosen) is left out so the server picks the product's or a character's picture
        ...(ctx.startImage !== undefined ? { startImage: ctx.startImage } : {}),
        ...(files.length ? { attachmentIds: files.map((f) => f.id) } : {}),
      }),
    });
    if (r.error) {
      setError(r.error);
      throw new Error(r.error);
    }
    appendMessages(r.data!);
    setFiles([]);
    void loadThreads(showArchived, query.trim());
  };

  /** Uploads chosen files to the project (making one if needed); each becomes a chip in the composer. */
  const attach = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError(null);
    const threadId = activeId ?? (await newThread());
    if (!threadId) return;
    await uploadTo(threadId, Array.from(list), files.length);
  };

  const uploadTo = async (threadId: string, list: File[], already: number) => {
    const chosen = list.slice(0, Math.max(0, MAX_ATTACHMENTS - already));
    if (chosen.length < list.length) setError(`Attach at most ${MAX_ATTACHMENTS} files to one message.`);
    setUploading((n) => n + chosen.length);
    for (const file of chosen) {
      const form = new FormData();
      form.append("file", file);
      try {
        const res = await fetch(`/api/studio/threads/${threadId}/attachments`, { method: "POST", body: form, credentials: "same-origin" });
        const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: { attachments?: AttachedFile[] }; error?: { message?: string } } | null;
        const added = json?.data?.attachments ?? [];
        if (res.ok && json?.ok && added.length) setFiles((f) => [...f, ...added]);
        else setError(`${file.name}: ${json?.error?.message ?? friendlyStatus(res.status)}`);
      } catch {
        setError("No connection. Check your internet and try again.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  // Arrivals from outside the Studio, once per page load (Strict Mode runs effects twice in development).
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current) return;
    arrived.current = true;
    if (shared) {
      void (async () => {
        if (shared !== "1") {
          setError(
            shared === "unavailable"
              ? "The app was still setting up, so the shared files did not arrive. Share them again and they will open here."
              : "The shared files could not be received. Please share them again.",
          );
          router.replace(activeId ? `/content?project=${activeId}` : "/content", { scroll: false });
          return;
        }
        // Files shared from the phone's gallery (public/sw.js parked them): a fresh project, files attached, text in the composer.
        const payload = await takeShared().catch(() => null);
        if (!payload || (payload.files.length === 0 && !payload.text)) {
          setError("The shared files were not found. Please share them again.");
          router.replace(activeId ? `/content?project=${activeId}` : "/content", { scroll: false });
          return;
        }
        const threadId = await newThread();
        if (!threadId) return;
        if (payload.text) chatRef.current?.setDraft(payload.text.slice(0, 2000));
        if (payload.files.length) await uploadTo(threadId, payload.files, 0);
      })();
    } else if (startNew) {
      void newThread();
    }
    // Runs once on arrival; later changes to these values are the Studio's own navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const detach = async (id: string) => {
    setFiles((f) => f.filter((x) => x.id !== id));
    // Not yet sent with a message, so nothing else points at it.
    await callApi(`/api/studio/attachments/${id}`, { method: "DELETE" });
  };

  const makeFromScript = async (id: string, script?: VideoScript) => {
    setError(null);
    const r = await callApi<MessageView>(`/api/studio/messages/${id}/from-script`, { method: "POST", body: JSON.stringify(script ? { script } : {}) });
    if (r.error) {
      setError(r.error);
      return;
    }
    // An edited script is kept on its card, so what is shown is what was made.
    if (script) setDetail((d) => (d ? { ...d, messages: d.messages.map((m) => (m.id === id && m.meta ? { ...m, meta: { ...m.meta, script } } : m)) } : d));
    appendMessages([r.data!]);
  };

  const patchQuote = async (id: string, patch: Partial<Pick<QuoteMeta, "seconds" | "aspectRatio" | "prompt" | "mode" | "modelKey">> & { choices?: StudioChoices; removeAttachment?: string }) => {
    const r = await callApi<MessageView>(`/api/studio/messages/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
    if (r.error) setError(r.error);
    else replaceMessage(r.data!);
  };

  const generate = async (id: string) => {
    setError(null);
    const r = await callApi<MessageView>(`/api/studio/messages/${id}/generate`, { method: "POST", body: JSON.stringify({}) });
    if (r.error) {
      setError(r.error);
      void refreshBalances();
      return;
    }
    replaceMessage(r.data!);
    void refreshBalances();
  };

  const derive = async (assetId: string, mode: BuildOnAction) => {
    setError(null);
    const r = await callApi<MessageView>("/api/studio/derive", { method: "POST", body: JSON.stringify({ assetId, mode }) });
    if (r.error) setError(r.error);
    else appendMessages([r.data!]);
  };

  const improve = async (assetId: string, suggestions: string) => {
    setError(null);
    const r = await callApi<MessageView>("/api/studio/improve", { method: "POST", body: JSON.stringify({ assetId, suggestions }) });
    if (r.error) setError(r.error);
    else appendMessages([r.data!]);
  };

  const sendFeedback = async (messageId: string, assetId: string, input: Partial<FeedbackView>): Promise<FeedbackView | null> => {
    const r = await callApi<FeedbackView>(`/api/studio/assets/${assetId}/feedback`, { method: "POST", body: JSON.stringify(input) });
    if (r.error) {
      setError(r.error);
      return null;
    }
    setDetail((d) => (d ? { ...d, messages: d.messages.map((m) => (m.id === messageId ? { ...m, feedback: r.data! } : m)) } : d));
    return r.data!;
  };

  const again = async (id: string) => {
    const r = await callApi<MessageView>(`/api/studio/messages/${id}/again`, { method: "POST", body: JSON.stringify({}) });
    if (r.error) setError(r.error);
    else appendMessages([r.data!]);
  };

  const setArchived = async (archived: boolean) => {
    if (!detail) return;
    const r = await callApi<{ archived: boolean }>(`/api/studio/threads/${detail.thread.id}`, {
      method: "PATCH",
      body: JSON.stringify({ archived }),
    });
    if (r.error) {
      setError(r.error);
      return;
    }
    setDetail({ ...detail, thread: { ...detail.thread, archived } });
    void loadThreads(showArchived, query.trim());
  };

  const rename = async (raw: string) => {
    if (!detail) return;
    const title = raw.trim();
    setRenaming(null);
    if (!title || title === detail.thread.title) return;
    const r = await callApi<{ title: string }>(`/api/studio/threads/${detail.thread.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
    if (r.error) setError(r.error);
    else {
      setDetail({ ...detail, thread: { ...detail.thread, title: r.data!.title } });
      void loadThreads(showArchived, query.trim());
    }
  };

  const openBuy = (need: number | null) => {
    if (!canBuy) {
      setError("Ask an owner or brand manager in your organisation to top up credits.");
      return;
    }
    setBuyNeed(need);
    setBuyOpen(true);
  };

  const live = useMemo(() => {
    if (!draft.trim()) return null;
    const { command, meta } = interpret(draft);
    if (command === "quote" || command === "help" || command === "script") return null;
    // Attached files change the kind of generation (and so the price) the same way the server will.
    const mode = routeMode(meta.mode, countAttachments(files), meta.prompt).mode;
    const clip = files.find((f) => f.kind === "VIDEO");
    const seconds = mode === "edit" && clip?.durationSeconds ? Math.min(30, Math.max(4, Math.ceil(clip.durationSeconds))) : meta.seconds;
    try {
      return quoteCost(pricing, models, { mode, seconds, modelKey: null });
    } catch {
      return null;
    }
  }, [draft, pricing, models, files]);
  const archived = detail?.thread.archived ?? false;

  return (
    <div className="grid h-full min-h-0 gap-0 lg:grid-cols-[272px_minmax(0,1fr)]">
      {/* ── Projects: a column on large screens, a sheet over the chat on phones and tablets ── */}
      <div
        aria-hidden
        onClick={() => setProjectsOpen(false)}
        className={cn("fixed inset-0 z-30 bg-black/50 transition-opacity lg:hidden", projectsOpen ? "opacity-100" : "pointer-events-none opacity-0")}
      />
      <aside
        id="studio-projects"
        className={cn(
          "min-h-0 flex-col overflow-hidden border-line bg-surface lg:static lg:z-auto lg:flex lg:w-auto lg:border-r lg:shadow-none",
          projectsOpen ? "fixed bottom-0 left-0 top-[60px] z-40 flex w-[300px] max-w-[85vw] border-r shadow-2xl" : "hidden",
        )}
        aria-label="Projects"
      >
        <div className="flex items-center justify-between border-b border-line px-3 py-2 lg:hidden">
          <span className="text-sm font-semibold text-ink">Projects</span>
          <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" onClick={() => setProjectsOpen(false)} aria-label="Close projects">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 border-b border-line p-3">
          <button type="button" className="btn-primary w-full" onClick={() => void newThread()}>
            <Plus className="h-4 w-4" /> New project
          </button>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <label className="sr-only" htmlFor="project-search">Search projects</label>
            <input
              id="project-search"
              className="input pl-9"
              placeholder="Search projects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="flex rounded-lg bg-surface p-0.5 text-xs">
            {[false, true].map((a) => (
              <button
                key={String(a)}
                type="button"
                className={cn("min-h-[32px] flex-1 rounded-md", showArchived === a ? "bg-raised font-medium text-ink shadow-sm" : "text-muted")}
                onClick={() => setShowArchived(a)}
                aria-pressed={showArchived === a}
              >
                {a ? "Archived" : "Active"}
              </button>
            ))}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto p-2">
          {threads.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-muted">
              {showArchived ? "No archived projects." : "No projects yet. Describe a video to start one."}
            </li>
          )}
          {threads.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => void openThread(t.id)}
                className={cn(
                  "w-full rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  t.id === activeId ? "bg-primary/10 text-ink" : "text-ink hover:bg-surface",
                )}
                aria-current={t.id === activeId ? "true" : undefined}
              >
                <span className="line-clamp-1 font-medium">{t.title}</span>
                <span className="text-xs text-muted">
                  {t.clips} item{t.clips === 1 ? "" : "s"} · {new Date(t.updatedAt).toLocaleDateString("en-KE", { day: "numeric", month: "short" })}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t border-line p-3">
          <Link href="/content/assets" className="btn-quiet w-full">
            <Library className="h-4 w-4" /> Media library
          </Link>
        </div>
      </aside>

      {/* ── Chat ─────────────────────────────────────────────── */}
      <section className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden px-2 py-2 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            className="btn-quiet min-h-[36px] shrink-0 px-2.5 text-xs lg:hidden"
            onClick={() => setProjectsOpen((o) => !o)}
            aria-expanded={projectsOpen}
            aria-controls="studio-projects"
            aria-label={`Projects (${threads.length})`}
          >
            <FolderOpen className="h-4 w-4" /> <span className="hidden sm:inline">Projects</span> <span aria-hidden>{threads.length}</span>
          </button>
          <div className="mr-auto min-w-0 flex-1">
            {renaming !== null ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void rename(renaming);
                }}
              >
                <label className="sr-only" htmlFor="rename-project">Project name</label>
                <input
                  id="rename-project"
                  autoFocus
                  className="input min-h-[36px] py-1"
                  value={renaming}
                  maxLength={120}
                  onChange={(e) => setRenaming(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                />
                <button type="submit" className="btn-primary min-h-[36px] px-3" aria-label="Save name"><Check className="h-4 w-4" /></button>
                <button type="button" className="btn-quiet min-h-[36px] px-3" aria-label="Cancel" onClick={() => setRenaming(null)}><X className="h-4 w-4" /></button>
              </form>
            ) : (
              <div className="flex min-w-0 items-center gap-1 sm:block">
                <h2 className="min-w-0 truncate text-base font-semibold text-ink sm:line-clamp-1 sm:text-lg">{detail?.thread.title ?? "New project"}</h2>
                {/* Phones: rename and archive sit beside the title as icons. */}
                {detail ? (
                  <span className="flex shrink-0 sm:hidden">
                    <button type="button" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-ink" onClick={() => setRenaming(detail.thread.title)} aria-label="Rename project">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-ink"
                      onClick={() => void setArchived(!detail.thread.archived)}
                      aria-label={detail.thread.archived ? "Restore project" : "Archive project"}
                    >
                      {detail.thread.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                    </button>
                  </span>
                ) : null}
              </div>
            )}
            {detail && renaming === null && (
              <div className="hidden gap-3 text-xs text-muted sm:flex">
                <button type="button" className="inline-flex min-h-[28px] items-center gap-1 hover:text-ink" onClick={() => setRenaming(detail.thread.title)}>
                  <Pencil className="h-3.5 w-3.5" /> Rename
                </button>
                <button type="button" className="inline-flex min-h-[28px] items-center gap-1 hover:text-ink" onClick={() => void setArchived(!detail.thread.archived)}>
                  {detail.thread.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                  {detail.thread.archived ? "Restore" : "Archive"}
                </button>
              </div>
            )}
          </div>
          {/* The top bar already shows the balance on phones. */}
          <div className="hidden items-center gap-2 sm:flex" aria-label="Credit balance">
            {balances.unmetered ? (
              <span className="rounded-full border border-line bg-raised px-3 py-1.5 text-xs text-muted">Internal plan: credits not charged</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-3 py-1.5 text-xs text-ink">
                <Sparkles className="h-3.5 w-3.5 text-primary" /> {balances.credits.toLocaleString("en-KE")} credits
              </span>
            )}
            {canBuy && !balances.unmetered && (
              <button type="button" className="btn-quiet min-h-[36px] px-3 text-xs" onClick={() => openBuy(null)}>
                <Coins className="h-4 w-4" /> Top up
              </button>
            )}
          </div>
        </div>

        {detail?.order && (
          <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-ink">
            Producing order <Link href={`/app/orders/${detail.order.id}`} className="font-semibold underline">{detail.order.number}</Link> for{" "}
            {detail.order.customerName}:{" "}
            {detail.order.kind === "VIDEO" ? `a ${detail.order.videoSeconds}-second video` : `${detail.order.imageTokens} image(s)`}. Finished
            files are attached to the order.
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        {contextOptions ? <ContextBar options={contextOptions} value={ctx} onChange={setCtx} disabled={detail?.thread.archived ?? false} /> : null}
        <AnimatedAIChat
          ref={chatRef}
          commands={STUDIO_COMMANDS}
          onSend={send}
          onDraftChange={setDraft}
          disabled={archived}
          placeholder={archived ? "Restore this project to keep working" : files.length ? "Say what to make from these files" : "Describe a video, or type / for commands"}
          assistantName="Studio"
          className="min-h-0 flex-1 rounded-2xl border border-line px-2 py-2 sm:px-6 sm:py-4"
          hideChips={messages.length > 0}
          tools={
            <>
              <button
                type="button"
                aria-label="Attach pictures, a clip or audio"
                title="Attach pictures (PNG, JPEG, WebP), an MP4 clip or WAV audio, up to 30 seconds"
                disabled={archived || uploading > 0 || files.length >= MAX_ATTACHMENTS}
                onClick={() => fileRef.current?.click()}
                className="rounded-lg p-2 text-ink/50 transition-colors hover:text-ink/90 disabled:opacity-40"
              >
                {uploading > 0 ? <LoaderIcon className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
              </button>
              <input ref={fileRef} type="file" accept={ATTACHMENT_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void attach(e.target.files)} />
            </>
          }
          attachments={
            files.length || uploading ? (
              <div className="space-y-1">
                <AttachmentChips files={files} onRemove={(id) => void detach(id)} />
                {uploading > 0 && <p className="text-xs text-ink/50">Uploading {uploading} file{uploading === 1 ? "" : "s"}…</p>}
                <p className="text-[11px] text-ink/40">
                  Your files stay with this project and go to the AI provider only to make your result. Only attach people who agreed to appear in your ads.{" "}
                  <a href="/privacy" target="_blank" className="underline hover:text-ink/70">Privacy</a>
                </p>
              </div>
            ) : null
          }
          footer={
            live ? (
              <p className="text-center text-xs text-ink/50" aria-live="polite">
                Quote on send: {live.credits} credits ({formatKES(live.cents)} at the pay-as-you-go rate). Nothing is charged until you press Generate.
              </p>
            ) : null
          }
        >
          {/* min-h-0: when space is short the list scrolls; the composer below is never pushed out. */}
          <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1" aria-live="polite">
            {messages.length === 0 && (
              <div className="py-8 text-center">
                <p className="text-lg text-ink/80">What are we making?</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-ink/50">
                  Describe a scene. Say how long (&ldquo;15 seconds&rdquo;) and which shape (&ldquo;vertical&rdquo;). You will see the
                  credit cost before anything is generated.
                </p>
                {canAutomate && (
                  <div className="mx-auto mt-6 grid max-w-xl gap-2 text-left sm:grid-cols-2">
                    <a href="/app/autopilot/new" className="rounded-xl border border-line p-3 transition-colors hover:border-primary/50">
                      <span className="block text-sm font-medium text-ink">Show off a product every week</span>
                      <span className="block text-xs text-ink/50">Autopilot makes the post and asks you before it goes out.</span>
                    </a>
                    <a href="/app/autopilot" className="rounded-xl border border-line p-3 transition-colors hover:border-primary/50">
                      <span className="block text-sm font-medium text-ink">See what Autopilot has made</span>
                      <span className="block text-xs text-ink/50">Approve waiting posts and check what went out.</span>
                    </a>
                  </div>
                )}
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id}>
                {m.role === "USER" ? (
                  <UserBubble text={m.body} files={m.meta?.attachments} />
                ) : m.kind === "SCRIPT" ? (
                  <ScriptCard message={m} onMake={(script) => makeFromScript(m.id, script)} />
                ) : m.asset ? (
                  <GenerationCard
                    asset={m.asset}
                    feedback={m.feedback ?? null}
                    onFeedback={(input) => sendFeedback(m.id, m.asset!.id, input)}
                    onReuse={(text) => chatRef.current?.setDraft(text)}
                    onDerive={(mode) => derive(m.asset!.id, mode)}
                    unavailable={unavailableModes}
                    onAgain={() => again(m.id)}
                    onImprove={(text) => improve(m.asset!.id, text)}
                    onAutomate={canAutomate ? () => router.push(`/app/autopilot/new?asset=${m.asset!.id}`) : undefined}
                    onMediaLoaded={onMediaLoaded}
                  />
                ) : m.kind === "QUOTE" && m.meta ? (
                  <QuoteCard
                    pricing={pricing}
                    models={models}
                    message={m}
                    balances={balances}
                    onPatch={(p) => patchQuote(m.id, p)}
                    onGenerate={() => generate(m.id)}
                    onBuy={(need) => openBuy(need)}
                    producingOrder={detail?.order?.number ?? null}
                  />
                ) : (
                  <AssistantText text={m.body} />
                )}
              </div>
            ))}
          </div>
        </AnimatedAIChat>
      </section>

      <BuyCredits open={buyOpen} onClose={() => setBuyOpen(false)} onBalances={setBalances} short={buyNeed} />
    </div>
  );
}
