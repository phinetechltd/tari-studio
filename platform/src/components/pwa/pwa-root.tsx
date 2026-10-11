"use client";

import { RefreshCw, WifiOff, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { clearAppBadge, registerServiceWorker, swSupported, unregisterServiceWorkers } from "@/lib/pwa-client";

/**
 * Mounted once in the root layout: registers the service worker (production only),
 * offers "Reload" when a new version is ready, says so when the connection drops,
 * opens the screen a tapped notification points to, and clears the icon badge.
 */
export function PwaRoot() {
  const router = useRouter();
  const [apply, setApply] = useState<(() => void) | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (!swSupported()) return;
    if (process.env.NODE_ENV !== "production") {
      void unregisterServiceWorkers();
      return;
    }
    void registerServiceWorker((fn) => setApply(() => fn)).catch(() => undefined);
  }, []);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // A tapped notification: the worker focuses this window and asks it to move.
  useEffect(() => {
    if (!swSupported()) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; href?: string } | null;
      if (data?.type !== "OPEN" || typeof data.href !== "string") return;
      try {
        const url = new URL(data.href, window.location.origin);
        if (url.origin === window.location.origin) router.push(url.pathname + url.search + url.hash);
      } catch {
        /* not a link on this site: stay put */
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && clearAppBadge();
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  return (
    <>
      {!online && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-[70] flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+8px)]"
        >
          <p className="flex items-center gap-2 rounded-full border border-warning/40 bg-raised/95 px-4 py-2 text-xs font-medium text-ink shadow-xl backdrop-blur-xl">
            <WifiOff className="h-3.5 w-3.5 text-warning" aria-hidden />
            You are offline. Nothing new is saved until you reconnect.
          </p>
        </div>
      )}

      {apply && (
        <div role="status" className="fixed inset-x-3 top-[72px] z-[65] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-primary/30 bg-raised/95 p-3 pl-4 text-sm text-ink shadow-2xl backdrop-blur-xl">
          <RefreshCw className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1">A new version of the app is ready.</span>
          <button type="button" className="btn-primary min-h-[36px] px-4 text-sm" onClick={() => apply()}>
            Reload
          </button>
          <button
            type="button"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-wash/[0.06] hover:text-ink"
            aria-label="Later"
            title="Later"
            onClick={() => setApply(null)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}
