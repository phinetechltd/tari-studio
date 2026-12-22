import { callApi } from "@/components/json-form";
import { PRODUCT_NAME } from "@/lib/brand";

/**
 * Browser-side helpers for the installed app (the PWA): the service worker and
 * its updates, the install prompt, push notifications on this phone, and files
 * shared to the app from the phone's gallery. Client components only.
 */

export const SW_URL = "/sw.js";
const SHARE_CACHE = "tari-share";
/** A share older than this is stale (the person moved on); it is dropped, not imported. */
const SHARE_MAX_AGE_MS = 60 * 60 * 1000;

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    /** Set by the inline script in the root layout, which runs before React and catches the event early. */
    __tariInstall?: BeforeInstallPromptEvent | null;
  }
}

export const swSupported = () => typeof navigator !== "undefined" && "serviceWorker" in navigator;

/* ---------- Install ---------- */

export interface InstallState {
  /** Running as the installed app (home-screen icon), not in a browser tab */
  standalone: boolean;
  /** The browser offered its own install prompt (Android Chrome, desktop Chrome and Edge) */
  canPrompt: boolean;
  /** iPhone or iPad: installing is Share, then Add to Home Screen */
  ios: boolean;
  android: boolean;
}

const SERVER_STATE: InstallState = { standalone: false, canPrompt: false, ios: false, android: false };
let state: InstallState | null = null;
const listeners = new Set<() => void>();
let listening = false;

function compute(): InstallState {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; the touch screen gives it away.
  const ios = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return { standalone, canPrompt: Boolean(window.__tariInstall), ios, android: /android/i.test(ua) };
}

function changed() {
  state = compute();
  listeners.forEach((l) => l());
}

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    window.__tariInstall = e as BeforeInstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    window.__tariInstall = null;
    changed();
  });
  window.matchMedia("(display-mode: standalone)").addEventListener("change", changed);
}

/** For useSyncExternalStore(subscribeInstall, installSnapshot, installServerSnapshot). */
export function subscribeInstall(cb: () => void) {
  listen();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export const installSnapshot = (): InstallState => (state ??= compute());
export const installServerSnapshot = (): InstallState => SERVER_STATE;

/** Shows the browser's install dialog; "unavailable" when the browser has not offered one. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = window.__tariInstall;
  if (!e) return "unavailable";
  await e.prompt();
  const choice = await e.userChoice;
  window.__tariInstall = null; // each prompt can be shown once
  changed();
  return choice.outcome;
}

/* ---------- Service worker and updates ---------- */

/**
 * Registers the service worker. When a new version has installed and is waiting,
 * `onUpdate` gets a function that switches to it (the page then reloads once).
 */
export async function registerServiceWorker(onUpdate: (apply: () => void) => void): Promise<ServiceWorkerRegistration | null> {
  if (!swSupported()) return null;
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
  let applying = false;
  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      applying = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    });
  // The first install also changes the controller (clients.claim); only an accepted update reloads.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (applying) window.location.reload();
  });
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
  reg.addEventListener("updatefound", () => {
    const worker = reg.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
    });
  });
  // An app left open for days still hears about new versions.
  const check = () => void reg.update().catch(() => undefined);
  setInterval(check, 60 * 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  return reg;
}

/** Development never runs the worker (its build files are not content-hashed); one left over is removed. */
export async function unregisterServiceWorkers() {
  if (!swSupported()) return;
  for (const reg of await navigator.serviceWorker.getRegistrations()) await reg.unregister();
}

/* ---------- Push notifications ---------- */

export type PushAvailability =
  | "ready" // can be turned on
  | "unsupported" // this browser has no web push
  | "install-first" // iPhone/iPad: push works only from the home-screen app
  | "blocked"; // the person said no; only the browser's site settings can undo it

export function pushAvailability(): PushAvailability {
  if (typeof window === "undefined") return "unsupported";
  const install = installSnapshot();
  if (install.ios && !install.standalone) return "install-first";
  if (!swSupported() || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ready";
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!swSupported()) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  if (process.env.NODE_ENV !== "production") return null;
  await navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (pushAvailability() === "unsupported") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return false;
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((b, i) => b === key[i]);
}

/** "Android · Chrome (app)": how a device is named in the list of phones that get notifications. */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /android/i.test(ua)
    ? "Android"
    : /iphone/i.test(ua)
      ? "iPhone"
      : /ipad/i.test(ua) || installSnapshot().ios
        ? "iPad"
        : /windows/i.test(ua)
          ? "Windows"
          : /mac os/i.test(ua)
            ? "Mac"
            : /linux|cros/i.test(ua)
              ? "Computer"
              : "Device";
  const browser = ua.includes("Edg")
    ? "Edge"
    : ua.includes("OPR")
      ? "Opera"
      : ua.includes("SamsungBrowser")
        ? "Samsung Internet"
        : /firefox|fxios/i.test(ua)
          ? "Firefox"
          : /chrome|crios/i.test(ua)
            ? "Chrome"
            : /safari/i.test(ua)
              ? "Safari"
              : "Browser";
  return `${os} · ${browser}${installSnapshot().standalone ? " (app)" : ""}`;
}

export type PushResult = { ok: true } | { ok: false; message: string };

/** Asks for permission, subscribes this browser and tells the server. */
export async function enablePush(): Promise<PushResult> {
  const availability = pushAvailability();
  if (availability === "install-first") return { ok: false, message: `Add ${PRODUCT_NAME} to your Home Screen first, then open it from there and turn notifications on.` };
  if (availability === "unsupported") return { ok: false, message: "This browser cannot show notifications. Try Chrome, Edge, Firefox or Samsung Internet." };
  if (availability === "blocked") return { ok: false, message: "Notifications are blocked for this site. Allow them in your browser's site settings, then try again." };

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, message: "Notifications were not allowed. You can turn them on any time from here." };

  const key = await callApi<{ publicKey: string | null }>("/api/push/key", "GET");
  if (!key.ok || !key.data?.publicKey) return { ok: false, message: key.error?.message ?? "Notifications on this phone are not available yet. Please try again later." };

  const reg = await registration();
  if (!reg) return { ok: false, message: "Notifications work on the live site, not in development." };

  try {
    const bytes = keyBytes(key.data.publicKey);
    let sub = await reg.pushManager.getSubscription();
    // Subscribed with another server key (a reset): start over with the current one.
    if (sub && !sameKey(sub, bytes)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    const saved = await callApi("/api/push/subscriptions", "POST", { ...sub.toJSON(), label: deviceLabel() });
    if (!saved.ok) return { ok: false, message: saved.error?.message ?? "Could not turn notifications on. Please try again." };
    return { ok: true };
  } catch {
    return { ok: false, message: "This phone could not be set up for notifications. Check your connection and try again." };
  }
}

/** Stops notifications on this browser: forgets it on the server and unsubscribes. */
export async function disablePush(): Promise<void> {
  const sub = await currentPushSubscription().catch(() => null);
  if (!sub) return;
  await callApi("/api/push/subscriptions", "DELETE", { endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => undefined);
}

/* ---------- Files shared to the app ---------- */

export interface SharedPayload {
  text: string;
  files: File[];
}

interface ShareMeta {
  title?: string;
  text?: string;
  url?: string;
  at?: number;
  files?: Array<{ key: string; name: string; type: string }>;
}

/**
 * Takes what was shared to the app (the service worker parked it in a cache) and
 * clears it, so it is imported once. Null when nothing is waiting.
 */
export async function takeShared(): Promise<SharedPayload | null> {
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(SHARE_CACHE);
  const metaResponse = await cache.match("/__share/meta");
  if (!metaResponse) return null;
  try {
    const meta = (await metaResponse.json()) as ShareMeta;
    if (!meta.at || Date.now() - meta.at > SHARE_MAX_AGE_MS) return null;
    const files: File[] = [];
    for (const f of meta.files ?? []) {
      const r = await cache.match(f.key);
      if (!r) continue;
      const blob = await r.blob();
      files.push(new File([blob], f.name, { type: f.type || blob.type }));
    }
    // Apps share a link as text, a url, or both; keep each piece once.
    const parts = [...new Set([meta.title, meta.text, meta.url].map((s) => (s ?? "").trim()).filter(Boolean))];
    const text = parts.filter((p) => !parts.some((q) => q !== p && q.includes(p))).join("\n");
    return { text, files };
  } finally {
    for (const k of await cache.keys()) await cache.delete(k);
  }
}

/* ---------- App badge ---------- */

/** The dot on the home-screen icon that push sets; cleared when the app is looked at. */
export function clearAppBadge() {
  const nav = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
  void nav.clearAppBadge?.().catch(() => undefined);
}
