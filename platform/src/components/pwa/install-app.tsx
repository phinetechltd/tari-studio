"use client";

import { Download, Share, Smartphone, SquarePlus, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { PRODUCT_NAME } from "@/lib/brand";
import { installServerSnapshot, installSnapshot, promptInstall, subscribeInstall, type InstallState } from "@/lib/pwa-client";
import { cn } from "@/lib/utils";

/** Install state that re-renders when the browser offers (or stops offering) to install. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstall, installSnapshot, installServerSnapshot);
}

/** Whether there is anything to offer: not already the app, and the browser can install (or it is an iPhone). */
export const canOfferInstall = (s: InstallState) => !s.standalone && (s.canPrompt || s.ios);

/**
 * "Install app": the browser's own install dialog where it offers one (Android,
 * desktop Chrome and Edge), the Add to Home Screen steps on iPhone and iPad.
 * Renders nothing when there is nothing to offer, including inside the app itself.
 */
export function InstallAppButton({ className, children, onInstalled }: { className?: string; children?: ReactNode; onInstalled?: () => void }) {
  const install = useInstallState();
  const [iosOpen, setIosOpen] = useState(false);
  if (!canOfferInstall(install)) return null;

  const onClick = async () => {
    if (install.canPrompt) {
      if ((await promptInstall()) === "accepted") onInstalled?.();
      return;
    }
    setIosOpen(true);
  };

  return (
    <>
      <button type="button" className={className ?? "btn-quiet"} onClick={() => void onClick()}>
        {children ?? (
          <>
            <Download className="h-4 w-4" aria-hidden /> Install app
          </>
        )}
      </button>
      <IosInstallSheet open={iosOpen} onClose={() => setIosOpen(false)} />
    </>
  );
}

/** The three steps to add the app on an iPhone or iPad (Safari has no install button). */
export function IosInstallSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="ios-install-title"
      className="m-auto w-[min(420px,calc(100vw-2rem))] rounded-3xl border border-wash/[0.1] bg-raised p-0 text-ink shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm"
    >
      <div className="p-5">
        <div className="flex items-start gap-3">
          <img src="/icons/icon-192.png" alt="" width={48} height={48} className="h-12 w-12 rounded-2xl" />
          <div className="min-w-0 flex-1">
            <h2 id="ios-install-title" className="text-base font-semibold">
              Add {PRODUCT_NAME} to your Home Screen
            </h2>
            <p className="mt-0.5 text-sm text-muted">It opens full screen like an app, and can send you notifications.</p>
          </div>
          <button type="button" onClick={onClose} className="-mr-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <ol className="mt-5 space-y-3 text-sm">
          <Step n={1} icon={<Share className="h-4 w-4" aria-hidden />}>
            Tap <strong>Share</strong> in the browser bar (the square with an arrow pointing up).
          </Step>
          <Step n={2} icon={<SquarePlus className="h-4 w-4" aria-hidden />}>
            Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
          </Step>
          <Step n={3} icon={<Smartphone className="h-4 w-4" aria-hidden />}>
            Open {PRODUCT_NAME} from its new icon. Turn on notifications from <strong>Profile</strong> in the app.
          </Step>
        </ol>
        <p className="mt-4 text-xs text-muted">Needs iOS 16.4 or later for notifications. In Chrome on iPhone, Share is at the top right.</p>
        <button type="button" className="btn-primary mt-5 w-full" onClick={onClose}>
          Got it
        </button>
      </div>
    </dialog>
  );
}

function Step({ n, icon, children }: { n: number; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary" aria-hidden>
        {icon}
      </span>
      <span className="pt-1.5">
        <span className="sr-only">Step {n}: </span>
        {children}
      </span>
    </li>
  );
}

const CARD_KEY = "pwa-install-card-dismissed";
const CARD_SNOOZE_MS = 30 * 24 * 3600 * 1000;

/**
 * The "Get the app" card on the home screen, for phones in a browser tab. Hiding
 * it snoozes it for a month (on this browser only).
 */
export function InstallAppCard({ className }: { className?: string }) {
  const install = useInstallState();
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      const at = Number(window.localStorage.getItem(CARD_KEY) ?? 0);
      setHidden(Date.now() - at < CARD_SNOOZE_MS);
    } catch {
      setHidden(false);
    }
  }, []);

  if (hidden || !canOfferInstall(install)) return null;

  const dismiss = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(CARD_KEY, String(Date.now()));
    } catch {
      /* storage blocked: hidden for this visit only */
    }
  };

  return (
    <aside className={cn("card flex items-center gap-3 p-4 lg:hidden", className)} aria-label="Get the app">
      <img src="/icons/icon-192.png" alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">Get the {PRODUCT_NAME} app</p>
        <p className="text-xs text-muted">Opens full screen, hears when videos are ready, and takes photos straight from your gallery.</p>
      </div>
      <InstallAppButton className="btn-primary min-h-[36px] shrink-0 px-4 text-sm" onInstalled={dismiss}>
        Install
      </InstallAppButton>
      <button type="button" onClick={dismiss} className="-mr-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink" aria-label="Not now" title="Not now">
        <X className="h-4 w-4" />
      </button>
    </aside>
  );
}
