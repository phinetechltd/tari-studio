"use client";

import { Sparkles, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { AssistantPanel } from "@/components/assistant/assistant-panel";

/**
 * The floating assistant: a pill button inset from the corner of every console
 * screen. Pressing it opens a side panel with the same chat as the Assistant
 * page — the person never has to leave what they are doing. The panel sends
 * the screen the person is on with every message, and the last chat carries
 * over between visits.
 */

interface ThreadView {
  id: string;
  title: string;
}

export function FloatingAssistant(props: {
  assistantName: string;
  welcome: string;
  tier: "free" | "paid";
  vision: boolean;
  maxInputChars: number;
  initialThreads: ThreadView[];
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname() ?? "";

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // The Assistant page is the chat itself: no second launcher on top of it.
  if (!mounted || pathname.startsWith("/app/assistant")) return null;

  // Screens with their own bar at the bottom (the dashboard's prompt bar, the Studio's composer)
  // get the closed launcher lifted clear of it, so neither covers the other's button.
  // On phones the tab bar adds its height (--tabbar, 0 elsewhere).
  const lift = open
    ? "bottom-[calc(var(--tabbar)+1.5rem)]"
    : pathname === "/app"
      ? "bottom-[calc(var(--tabbar)+6rem)]"
      : pathname === "/content"
        ? // On phones the Studio's composer (and its Send button) fills the bottom; the assistant stays in the menu.
          "max-sm:hidden sm:bottom-[244px]"
        : "bottom-[calc(var(--tabbar)+1.5rem)]";

  return (
    <>
      <div
        role="dialog"
        aria-label={`${props.assistantName} chat`}
        aria-hidden={!open}
        // Closed, it is not just invisible: keyboard focus cannot land inside it either.
        inert={!open}
        className={`fixed z-40 flex flex-col overflow-hidden rounded-3xl border border-wash/[0.1] bg-surface shadow-2xl transition-all duration-200 ${
          open ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
        } inset-x-3 bottom-[calc(var(--tabbar)+84px)] top-[76px] sm:inset-x-auto sm:bottom-24 sm:right-5 sm:top-auto sm:h-[min(660px,calc(100dvh-140px))] sm:w-[min(408px,calc(100vw-2.5rem))]`}
      >
        <div className="flex shrink-0 items-center gap-2.5 border-b border-wash/[0.08] bg-gradient-to-r from-primary/[0.14] via-primary/[0.04] to-transparent px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/20" aria-hidden>
            <Sparkles className="h-4 w-4 text-primary" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{props.assistantName}</p>
            <p className="text-[11px] text-muted">{props.tier === "paid" ? "Premium" : "Standard"} · knows the screen you are on</p>
          </div>
          <Link href="/app/assistant" className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/10" onClick={() => setOpen(false)}>
            Full chat
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink"
            aria-label="Close the assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <AssistantPanel
            variant="drawer"
            initialThreads={props.initialThreads}
            assistantName={props.assistantName}
            welcome={props.welcome}
            tier={props.tier}
            vision={props.vision}
            maxInputChars={props.maxInputChars}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close the assistant" : `Ask ${props.assistantName}`}
        title={open ? "Close the assistant" : `Ask ${props.assistantName}`}
        className={`pill-gradient fixed ${lift} right-5 z-40 h-12 min-w-12 justify-center rounded-full shadow-xl transition-[transform,bottom] hover:scale-[1.03] active:scale-95 sm:right-6 sm:gap-2 sm:px-5`}
      >
        {open ? <X className="h-5 w-5" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />}
        <span className="hidden text-sm font-medium sm:inline">{open ? "Close" : "Ask Tari AI"}</span>
      </button>
    </>
  );
}
