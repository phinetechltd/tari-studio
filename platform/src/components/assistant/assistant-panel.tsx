"use client";

import { friendlyStatus } from "@/lib/friendly-errors";
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  HelpCircle,
  ImagePlus,
  LayoutTemplate,
  Package,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserRound,
  Wand2,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type ReactNode } from "react";

import { callApi } from "@/components/json-form";
import { describePage } from "@/components/assistant/page-context";
import { cn } from "@/lib/utils";

/**
 * The assistant chat: the full page (chats in a side column, a slide-over on
 * phones) and, in the drawer variant, the same chat in the floating side panel.
 * Both send the screen the person is on with every message, keep the whole
 * thread as memory, and let the person edit or delete any message. Proposals
 * show Apply / Dismiss; links open the thing it prepared.
 */

interface ProposalView {
  id: string;
  summary: string;
  kind: "change" | "link";
  href: string | null;
  status: string;
  error: string | null;
}

interface MessageView {
  id: string;
  role: "USER" | "ASSISTANT";
  text: string;
  attachments: number;
  createdAt: string;
  proposals: ProposalView[];
}

interface ThreadView {
  id: string;
  title: string;
  updatedAt?: string;
}

interface ThreadDetail {
  thread: ThreadView;
  messages: MessageView[];
}

interface SendResult {
  thread: ThreadView;
  messages: MessageView[];
}

const THREAD_KEY = "ap-assistant-thread";
const MAX_FILES = 3;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** One-tap starts for the empty drawer, so a new chat is never a blank page. */
const SUGGESTIONS = ["What can you do on this page?", "Create a product from my photo", "Write a caption for my brand", "Improve my image prompt"];

/** The full page's empty state: what the assistant can do, each a ready-made first message. */
const STARTERS: Array<{ icon: ReactNode; title: string; prompt: string; hint: string }> = [
  { icon: <Building2 className="h-4 w-4" />, title: "Fill in my brand", prompt: "Fill in my brand from this logo", hint: "Attach a logo or a photo" },
  { icon: <Package className="h-4 w-4" />, title: "Product from a photo", prompt: "Create a product from my photo", hint: "Attach the product picture" },
  { icon: <UserRound className="h-4 w-4" />, title: "Create a character", prompt: "Create a character called Mama Wanjiru: a cheerful market trader in a yellow headwrap", hint: "A face to reuse in ads" },
  { icon: <Wand2 className="h-4 w-4" />, title: "Improve an image prompt", prompt: "Improve my image prompt: ", hint: "Type your idea after the colon" },
  { icon: <LayoutTemplate className="h-4 w-4" />, title: "Start a template", prompt: "Create a template for weekend food specials", hint: "A look your team can reuse" },
  { icon: <HelpCircle className="h-4 w-4" />, title: "What can you do here?", prompt: "What can you do on this page?", hint: "Ideas for this screen" },
];

/** Same envelope as callApi, for multipart bodies (pictures attached). */
async function postForm<T>(url: string, form: FormData): Promise<{ ok: boolean; status: number; data?: T; error?: { message: string } }> {
  try {
    const res = await fetch(url, { method: "POST", body: form, credentials: "same-origin" });
    const json = (await res.json().catch(() => null)) as { ok: boolean; data?: T; error?: { message: string } } | null;
    if (json && typeof json.ok === "boolean") return { ...json, status: res.status };
    return { ok: false, status: res.status, error: { message: friendlyStatus(res.status) } };
  } catch {
    return { ok: false, status: 0, error: { message: "Could not reach the server. Check your connection and try again." } };
  }
}

const statusLabel: Record<string, string> = { APPLIED: "Applied", DISMISSED: "Dismissed", EXPIRED: "Expired", FAILED: "Failed" };

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" });

/** "now", "5 min", "3 h", "2 d", then the date. */
function ago(iso: string | undefined): string {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d`;
  return new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
}

function Avatar({ small }: { small?: boolean }) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary", small ? "h-7 w-7" : "h-8 w-8")} aria-hidden>
      <Sparkles className={small ? "h-3.5 w-3.5" : "h-4 w-4"} />
    </span>
  );
}

const actionBtn = "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-wash/[0.06] hover:text-ink";

export function AssistantPanel(props: {
  initialThreads: ThreadView[];
  assistantName: string;
  welcome: string;
  tier: "free" | "paid";
  vision: boolean;
  maxInputChars: number;
  /** "drawer" fits the floating side panel: a thread select instead of the side column. */
  variant?: "page" | "drawer";
}) {
  const router = useRouter();
  const drawer = props.variant === "drawer";
  const [threads, setThreads] = useState<ThreadView[]>(props.initialThreads);
  const [activeId, setActiveId] = useState<string | null>(() => {
    // The person's last chat carries over between visits and the drawer.
    try {
      const saved = window.localStorage.getItem(THREAD_KEY);
      if (saved && props.initialThreads.some((t) => t.id === saved)) return saved;
    } catch {
      /* storage blocked */
    }
    return props.initialThreads[0]?.id ?? null;
  });
  const [activeTitle, setActiveTitle] = useState<string>(props.initialThreads[0]?.title ?? "");
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const tierLabel = props.tier === "paid" ? "Premium" : "Standard";

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let live = true;
    setLoading(true);
    void (async () => {
      const res = await callApi<ThreadDetail>(`/api/assistant/threads/${activeId}`, "GET");
      if (!live) return;
      setLoading(false);
      if (res.ok && res.data) {
        setMessages(res.data.messages);
        setActiveTitle(res.data.thread.title);
      }
    })();
    try {
      window.localStorage.setItem(THREAD_KEY, activeId);
    } catch {
      /* storage blocked */
    }
    return () => {
      live = false;
    };
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, busy]);

  // Thumbnails of the pictures about to be sent.
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  // The box grows with the message, up to a few lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [text]);

  function addFiles(list: FileList | File[] | null | undefined) {
    const picked = Array.from(list ?? []).filter((f) => IMAGE_TYPES.includes(f.type));
    if (picked.length === 0) return;
    setFiles((current) => [...current, ...picked].slice(0, MAX_FILES));
  }

  function removeFile(i: number) {
    setFiles((current) => current.filter((_, j) => j !== i));
    if (fileRef.current) fileRef.current.value = "";
  }

  async function createThread(): Promise<ThreadView | null> {
    const res = await callApi<ThreadView>("/api/assistant/threads", "POST", {});
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? "Could not start a new chat.");
      return null;
    }
    const t = res.data;
    setThreads((list) => [t, ...list]);
    return t;
  }

  async function newChat() {
    const t = await createThread();
    if (!t) return;
    setActiveId(t.id);
    setActiveTitle(t.title);
    setMessages([]);
    setListOpen(false);
    inputRef.current?.focus();
  }

  function openThread(id: string) {
    setActiveId(id);
    setListOpen(false);
    setEditing(null);
    setError(null);
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    const trimmed = text.trim();
    if (!trimmed && files.length === 0) return;
    setBusy(true);
    setError(null);
    // No chat yet: the first message starts one.
    let threadId = activeId;
    if (!threadId) {
      const t = await createThread();
      if (!t) {
        setBusy(false);
        return;
      }
      threadId = t.id;
      setActiveId(t.id);
      setActiveTitle(t.title);
    }
    const page = describePage();
    let res;
    if (files.length > 0) {
      const form = new FormData();
      form.set("text", trimmed);
      form.set("page", JSON.stringify(page));
      for (const f of files) form.append("file", f);
      res = await postForm<SendResult>(`/api/assistant/threads/${threadId}/messages`, form);
    } else {
      res = await callApi<SendResult>(`/api/assistant/threads/${threadId}/messages`, "POST", { text: trimmed, page });
    }
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? "Something went wrong.");
      return;
    }
    const data = res.data;
    setText("");
    setFiles([]);
    if (fileRef.current) fileRef.current.value = "";
    setMessages((m) => [...m, ...data.messages]);
    setActiveTitle(data.thread.title);
    // The chat just used goes to the top of the list.
    setThreads((list) => {
      const updated = { ...(list.find((x) => x.id === threadId) ?? { id: threadId! }), title: data.thread.title, updatedAt: new Date().toISOString() };
      return [updated, ...list.filter((x) => x.id !== threadId)];
    });
  }

  async function decide(proposalId: string, action: "apply" | "dismiss") {
    const res = await callApi<{ proposal: ProposalView; result: { message: string; href?: string } | null }>(`/api/assistant/proposals/${proposalId}`, "POST", { action });
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? "Something went wrong.");
      return;
    }
    setMessages((ms) => ms.map((m) => ({ ...m, proposals: m.proposals.map((p) => (p.id === proposalId ? { ...p, status: res.data!.proposal.status, error: res.data!.proposal.error } : p)) })));
    if (action === "apply" && res.data.result) {
      const href = res.data.result.href;
      setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "ASSISTANT", text: res.data!.result!.message, attachments: 0, createdAt: new Date().toISOString(), proposals: [] }]);
      if (href) router.push(href);
    }
  }

  async function saveEdit() {
    if (!editing) return;
    const trimmed = editing.text.trim();
    if (!trimmed) return;
    const res = await callApi<{ message: MessageView }>(`/api/assistant/messages/${editing.id}`, "PATCH", { text: trimmed });
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? "The edit did not save.");
      return;
    }
    setMessages((ms) => ms.map((m) => (m.id === editing.id ? res.data!.message : m)));
    setEditing(null);
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this message?")) return;
    const res = await callApi(`/api/assistant/messages/${id}`, "DELETE");
    if (!res.ok) {
      setError(res.error?.message ?? "The message was not deleted.");
      return;
    }
    setMessages((ms) => ms.filter((m) => m.id !== id));
  }

  async function copy(m: MessageView) {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopied(m.id);
      setTimeout(() => setCopied((c) => (c === m.id ? null : c)), 1500);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  }

  const startWith = (prompt: string) => {
    setText(prompt);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(prompt.length, prompt.length);
    });
  };

  // Pictures can be dropped onto the chat or pasted into the box.
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      if (Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      addFiles(e.dataTransfer.files);
    },
  };

  // ── pieces shared by the page and the drawer ──────────────────────────

  const proposalCards = (m: MessageView) =>
    m.proposals.length > 0 ? (
      <div className="mt-2 space-y-2">
        {m.proposals.map((p) => (
          <div key={p.id} className="rounded-xl border border-primary/25 bg-primary/[0.06] p-3 text-sm">
            <div className="flex items-start gap-2">
              {p.kind === "link" ? <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /> : <Wand2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />}
              <p className="min-w-0 flex-1 whitespace-pre-line break-words">{p.summary}</p>
            </div>
            {p.status === "PENDING" ? (
              <div className="mt-2.5 flex flex-wrap gap-2 pl-6">
                <button type="button" onClick={() => void decide(p.id, "apply")} className="btn-primary !min-h-[34px] px-3 py-1.5 text-xs">
                  {p.kind === "link" ? "Open" : "Apply"}
                </button>
                <button type="button" onClick={() => void decide(p.id, "dismiss")} className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:bg-raised hover:text-ink">
                  Dismiss
                </button>
              </div>
            ) : (
              <p className={cn("mt-2 pl-6 text-xs", p.status === "FAILED" ? "text-danger" : p.status === "APPLIED" ? "text-success" : "text-muted")}>
                {statusLabel[p.status] ?? p.status}
                {p.error ? `: ${p.error}` : ""}
              </p>
            )}
          </div>
        ))}
      </div>
    ) : null;

  const editBox = (m: MessageView) =>
    editing?.id === m.id ? (
      <div className="mt-2 rounded-xl border border-line bg-raised p-2">
        <textarea
          value={editing.text}
          onChange={(e) => setEditing({ id: editing.id, text: e.target.value })}
          rows={3}
          className="input min-h-[60px] w-full text-sm"
          aria-label="Edit the message"
        />
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => void saveEdit()} className="btn-primary !min-h-[34px] px-3 py-1.5 text-xs">
            Save
          </button>
          <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted hover:bg-raised">
            Cancel
          </button>
        </div>
      </div>
    ) : null;

  // Actions stay visible (small, quiet) so they work on touch screens too.
  const actions = (m: MessageView) => (
    <span className="flex items-center gap-0.5">
      {m.role === "ASSISTANT" ? (
        <button type="button" onClick={() => void copy(m)} className={actionBtn} aria-label="Copy message" title="Copy">
          {copied === m.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      ) : null}
      {!m.id.startsWith("local-") ? (
        <>
          <button type="button" onClick={() => setEditing({ id: m.id, text: m.text })} className={actionBtn} aria-label="Edit message" title="Edit">
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => void remove(m.id)} className={cn(actionBtn, "hover:text-danger")} aria-label="Delete message" title="Delete">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </>
      ) : null}
    </span>
  );

  const messageList = (
    <div className="space-y-5">
      {messages.map((m) =>
        m.role === "USER" ? (
          <div key={m.id} className="flex flex-col items-end">
            <div className={cn("max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-sm leading-relaxed text-onprimary", !drawer && "sm:max-w-[75%]")}>
              {m.text}
              {m.attachments > 0 ? <p className="mt-1 text-xs text-onprimary/80">{m.attachments} picture{m.attachments === 1 ? "" : "s"} attached</p> : null}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
              {actions(m)}
              <time dateTime={m.createdAt}>{clock(m.createdAt)}</time>
            </div>
            <div className="w-full max-w-[88%]">{editBox(m)}</div>
          </div>
        ) : (
          <div key={m.id} className="flex gap-2.5">
            <Avatar small={drawer} />
            <div className={cn("min-w-0 max-w-[88%] flex-1", !drawer && "sm:max-w-[80%]")}>
              <div className="w-fit max-w-full whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm border border-line bg-raised px-4 py-2.5 text-sm leading-relaxed">{m.text}</div>
              {proposalCards(m)}
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                <time dateTime={m.createdAt}>{clock(m.createdAt)}</time>
                {actions(m)}
              </div>
              {editBox(m)}
            </div>
          </div>
        ),
      )}
      {busy ? (
        <div className="flex items-center gap-2.5" role="status">
          <Avatar small={drawer} />
          <span className="flex items-center gap-1 rounded-2xl rounded-tl-sm border border-line bg-raised px-4 py-3" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </span>
          <span className="text-xs text-muted">{props.assistantName} is thinking…</span>
        </div>
      ) : null}
      <div ref={bottomRef} />
    </div>
  );

  const errorBanner = error ? (
    <div role="alert" className={cn("flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger", drawer ? "mx-3 mb-2" : "mb-2")}>
      <span className="min-w-0 flex-1">{error}</span>
      <button type="button" onClick={() => setError(null)} className="shrink-0 rounded p-0.5 hover:bg-danger/10" aria-label="Dismiss the error">
        <X className="h-4 w-4" />
      </button>
    </div>
  ) : null;

  const nearLimit = text.length > props.maxInputChars * 0.8;
  const composer = (
    <form onSubmit={(e) => void send(e)}>
      {files.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label="Pictures to send">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {previews[i] ? <img src={previews[i]} alt={f.name} className="h-14 w-14 rounded-lg border border-line object-cover" /> : null}
              <button
                type="button"
                onClick={() => removeFile(i)}
                className="absolute -right-1.5 -top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink text-bg shadow"
                aria-label={`Remove ${f.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-end gap-1.5 rounded-2xl border border-line bg-raised/60 p-1.5 transition-colors focus-within:border-primary/50">
        <label
          className={cn(
            "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted transition-colors hover:bg-wash/[0.06] hover:text-ink",
            files.length >= MAX_FILES && "pointer-events-none opacity-40",
          )}
          title="Attach pictures (up to 3)"
        >
          <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(",")} multiple className="sr-only" onChange={(e) => addFiles(e.target.files)} />
          <ImagePlus className="h-5 w-5" aria-hidden />
          <span className="sr-only">Attach pictures</span>
        </label>
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, props.maxInputChars))}
          onPaste={(e: ClipboardEvent<HTMLTextAreaElement>) => {
            if (e.clipboardData.files.length > 0) {
              e.preventDefault();
              addFiles(e.clipboardData.files);
            }
          }}
          rows={1}
          placeholder={`Message ${props.assistantName}…`}
          className="max-h-[168px] min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-sm leading-5 text-ink placeholder:text-muted focus:outline-none"
          aria-label={`Message ${props.assistantName}`}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="submit"
          disabled={busy || (!text.trim() && files.length === 0)}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-onprimary transition-opacity hover:bg-primary/90 disabled:opacity-40"
          aria-label="Send"
        >
          <Send className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-muted">
        <span className={drawer ? "" : "hidden sm:inline"}>Enter sends · Shift+Enter adds a line{props.vision ? " · drop or paste pictures" : ""}</span>
        {nearLimit ? (
          <span className={cn("ml-auto tabular-nums", text.length >= props.maxInputChars && "text-danger")}>
            {text.length.toLocaleString("en-KE")}/{props.maxInputChars.toLocaleString("en-KE")}
          </span>
        ) : null}
      </div>
    </form>
  );

  // ── the drawer (floating panel) ───────────────────────────────────────

  if (drawer) {
    return (
      <div className="relative flex h-full min-h-0 flex-col" {...dropProps}>
        <div className="flex items-center gap-2 border-b border-line bg-raised/60 px-3 py-2">
          <select value={activeId ?? ""} onChange={(e) => setActiveId(e.target.value || null)} className="input !min-h-[36px] min-w-0 flex-1 text-sm" aria-label="Choose a chat">
            {threads.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
            {threads.length === 0 ? <option value="">No chats yet</option> : null}
          </select>
          <button type="button" onClick={() => void newChat()} className="btn-quiet shrink-0 !min-h-[36px] gap-1.5 px-3 text-sm" aria-label="New chat" title="Start a new chat">
            <Plus className="h-4 w-4" /> New
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {messages.length === 0 && !loading ? (
            <div className="rounded-2xl border border-line bg-raised p-4 text-sm">
              <p className="font-medium">{props.assistantName}</p>
              <p className="mt-1 text-muted">{props.welcome}</p>
              {!props.vision ? <p className="mt-2 text-xs text-muted">Tip: attached pictures are read by the premium assistant (an active plan or a recent top-up).</p> : null}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => startWith(s)}
                    className="rounded-full border border-line px-2.5 py-1 text-xs text-ink/80 transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-ink"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messageList}
        </div>
        {errorBanner}
        <div className="border-t border-line px-3 pb-3 pt-2.5">{composer}</div>
        {dragging ? (
          <div className="pointer-events-none absolute inset-2 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-bg/80 text-sm font-medium text-ink">Drop pictures to attach</div>
        ) : null}
      </div>
    );
  }

  // ── the full page ─────────────────────────────────────────────────────

  const shown = query.trim() ? threads.filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase())) : threads;

  return (
    <div className="flex h-full min-h-0">
      {/* Chats: a column on large screens, a slide-over on phones and tablets. */}
      <div
        aria-hidden
        onClick={() => setListOpen(false)}
        className={cn("fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity lg:hidden", listOpen ? "opacity-100" : "pointer-events-none opacity-0")}
      />
      <aside
        id="assistant-chats"
        aria-label="Chats"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[288px] max-w-[85vw] shrink-0 flex-col border-r border-line bg-surface transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0",
          listOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Avatar />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{props.assistantName}</p>
            <p className="text-[11px] text-muted">{tierLabel} · knows the screen you are on</p>
          </div>
          <button type="button" onClick={() => setListOpen(false)} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink lg:hidden" aria-label="Close the chat list">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-2 p-3">
          <button type="button" onClick={() => void newChat()} className="btn-primary w-full">
            <Plus className="h-4 w-4" /> New chat
          </button>
          {threads.length > 5 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <label className="sr-only" htmlFor="assistant-chat-search">Search chats</label>
              <input id="assistant-chat-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" className="input !min-h-[38px] pl-9 text-sm" />
            </div>
          ) : null}
        </div>
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => openThread(t.id)}
                aria-current={t.id === activeId ? "true" : undefined}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors",
                  t.id === activeId ? "bg-primary/10 font-medium text-ink" : "text-muted hover:bg-wash/[0.05] hover:text-ink",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                {t.updatedAt ? <span className="shrink-0 text-[11px] font-normal text-muted">{ago(t.updatedAt)}</span> : null}
              </button>
            </li>
          ))}
          {threads.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted">No chats yet. Ask anything to start one.</li> : null}
          {threads.length > 0 && shown.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted">No chat matches “{query}”.</li> : null}
        </ul>
      </aside>

      <section className="relative flex min-w-0 flex-1 flex-col" aria-label={`Chat with ${props.assistantName}`} {...dropProps}>
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-5">
          <button
            type="button"
            onClick={() => setListOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-wash/[0.06] hover:text-ink lg:hidden"
            aria-label="Show chats"
            aria-expanded={listOpen}
            aria-controls="assistant-chats"
          >
            <PanelLeft className="h-5 w-5" />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{activeId ? activeTitle || "New chat" : props.assistantName}</h1>
          <span className={cn("hidden shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex", props.tier === "paid" ? "bg-primary/15 text-primary" : "bg-wash/[0.06] text-muted")}>{tierLabel}</span>
          <button type="button" onClick={() => void newChat()} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-wash/[0.06] hover:text-ink lg:hidden" aria-label="New chat">
            <Plus className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-3 py-5 sm:px-6 sm:py-8">
            {messages.length === 0 && !loading ? (
              <div className="pb-4 pt-2 text-center sm:pt-6">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/15 text-primary" aria-hidden>
                  <Sparkles className="h-7 w-7" />
                </span>
                <h2 className="mt-4 text-xl font-semibold text-ink sm:text-2xl">How can {props.assistantName} help?</h2>
                <p className="mx-auto mt-2 max-w-lg text-sm text-muted">{props.welcome}</p>
                {!props.vision ? (
                  <p className="mx-auto mt-2 max-w-lg text-xs text-muted">Pictures you attach are read by the premium assistant, which comes with an active plan or a recent top-up.</p>
                ) : null}
                <div className="mt-6 grid grid-cols-2 gap-2 lg:grid-cols-3">
                  {STARTERS.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => startWith(s.prompt)}
                      className="group flex flex-col items-start rounded-xl border border-line bg-raised/60 p-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/[0.06]"
                    >
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary">{s.icon}</span>
                      <span className="mt-2 text-sm font-medium leading-snug text-ink">{s.title}</span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted sm:text-xs">{s.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {loading && messages.length === 0 ? <p className="py-10 text-center text-sm text-muted">Loading the chat…</p> : null}
            {messageList}
          </div>
        </div>

        <div className="shrink-0 border-t border-line bg-surface/80 px-3 pb-3 pt-2.5 backdrop-blur sm:px-6 sm:pb-4">
          <div className="mx-auto w-full max-w-3xl">
            {errorBanner}
            {composer}
          </div>
        </div>

        {dragging ? (
          <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-bg/80 text-sm font-medium text-ink">Drop pictures to attach</div>
        ) : null}
      </section>
    </div>
  );
}
