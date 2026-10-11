/*
 * Tari Studio's service worker: what makes the site an installable phone app.
 *
 * - Pages always come from the network (they are private and change often); when
 *   there is no connection, or the server is restarting, a small built-in page says
 *   so and retries by itself. Pages and API answers are never stored on the phone.
 * - Build files (/_next/static, content-hashed) are kept once fetched, so the app
 *   opens fast on slow networks. Icons and brand art are refreshed in the background.
 * - Push: shows the notification and opens the right screen when it is tapped.
 * - Share target: pictures, clips and audio shared from the phone's gallery arrive
 *   here, wait in a cache for a moment, and the Studio picks them up (?shared=1).
 *
 * Bump VERSION when this file changes; the app then offers "Reload to update".
 */
const VERSION = "2026-10-11.1";
const STATIC_CACHE = "tari-static-v1";
const ASSET_CACHE = "tari-assets-v1";
const SHARE_CACHE = "tari-share";
const STATIC_LIMIT = 300;
const ORIGIN = self.location.origin;

self.addEventListener("install", (event) => {
  // The offline page's picture and the notification icons must be here before they are needed.
  event.waitUntil(
    caches
      .open(ASSET_CACHE)
      .then((cache) => cache.addAll(["/icons/icon-192.png", "/icons/badge-96.png"]))
      .catch(() => undefined),
  );
  // No skipWaiting here: an update waits until the page agrees (the "Reload" button),
  // so nobody's half-typed prompt is swapped out from under them.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, ASSET_CACHE, SHARE_CACHE]);
      for (const key of await caches.keys()) {
        if (key.startsWith("tari-") && !keep.has(key)) await caches.delete(key);
      }
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") self.skipWaiting();
  if (data.type === "VERSION" && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return;

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") return;
  // Private by nature: API answers and media links are never cached here.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) return;

  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(staleWhileRevalidate(event));
  }
});

async function navigate(event) {
  try {
    const preloaded = await event.preloadResponse;
    const response = preloaded || (await fetch(event.request));
    // The proxy answers 502-504 while the app restarts during a deploy.
    if (response.status === 502 || response.status === 503 || response.status === 504) return fallbackPage("restarting");
    return response;
  } catch (error) {
    return fallbackPage("offline");
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    trim(cache, STATIC_LIMIT);
  }
  return response;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request)
    .then(async (response) => {
      if (response.ok && response.type === "basic") await cache.put(event.request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  return (await refresh) || new Response("", { status: 504 });
}

let trimming = false;
async function trim(cache, limit) {
  if (trimming) return;
  trimming = true;
  try {
    const keys = await cache.keys();
    // Oldest first: the files of builds that are long gone.
    for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
  } finally {
    trimming = false;
  }
}

/* ---------- Sharing from the phone's gallery ---------- */

function text(value) {
  return typeof value === "string" ? value.slice(0, 2000) : "";
}

async function receiveShare(request) {
  const back = (state) => Response.redirect(new URL(`/content?shared=${state}`, ORIGIN).href, 303);
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARE_CACHE);
    // A new share replaces anything the Studio has not picked up yet.
    for (const key of await cache.keys()) await cache.delete(key);
    const files = form
      .getAll("media")
      .filter((f) => f && typeof f === "object" && typeof f.size === "number" && f.size > 0)
      .slice(0, 10);
    const list = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const key = `/__share/file-${i}`;
      await cache.put(key, new Response(file, { headers: { "Content-Type": file.type || "application/octet-stream" } }));
      list.push({ key, name: file.name || `shared-${i + 1}`, type: file.type || "" });
    }
    const meta = { title: text(form.get("title")), text: text(form.get("text")), url: text(form.get("url")), files: list, at: Date.now() };
    await cache.put("/__share/meta", new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
    return back("1");
  } catch (error) {
    return back("failed");
  }
}

/* ---------- Push notifications ---------- */

function safeHref(href) {
  try {
    const url = new URL(typeof href === "string" ? href : "/app", ORIGIN);
    return url.origin === ORIGIN ? url.href : new URL("/app", ORIGIN).href;
  } catch (error) {
    return new URL("/app", ORIGIN).href;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (error) {
    data = { title: event.data ? event.data.text() : "" };
  }
  const title = (data.title || "Tari Studio").slice(0, 120);
  const options = {
    body: (data.body || "").slice(0, 300),
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { href: safeHref(data.href) },
  };
  if (data.tag) {
    options.tag = String(data.tag);
    options.renotify = true;
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => undefined) : undefined,
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = safeHref(event.notification.data && event.notification.data.href);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== ORIGIN) continue;
        await client.focus();
        // The page moves itself (keeps the app's own navigation); navigate() is the fallback.
        client.postMessage({ type: "OPEN", href });
        return;
      }
      await self.clients.openWindow(href);
    })(),
  );
});

// The browser renewed the push address: tell the server, so notifications keep arriving.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription;
      let fresh = event.newSubscription;
      const key = old && old.options && old.options.applicationServerKey;
      if (!fresh && key) fresh = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      if (!fresh) return;
      const json = { "Content-Type": "application/json" };
      await fetch("/api/push/subscriptions", { method: "POST", headers: json, credentials: "same-origin", body: JSON.stringify(fresh.toJSON()) });
      if (old && old.endpoint !== fresh.endpoint) {
        await fetch("/api/push/subscriptions", { method: "DELETE", headers: json, credentials: "same-origin", body: JSON.stringify({ endpoint: old.endpoint }) });
      }
    })().catch(() => undefined),
  );
});

/* ---------- The page shown with no connection ---------- */

function fallbackPage(kind) {
  const offline = kind === "offline";
  const heading = offline ? "You are offline" : "Back in a moment";
  const body = offline
    ? "Tari Studio needs the internet to open this screen. Nothing is lost: what you already sent is saved, and generations keep running while you are away."
    : "Tari Studio is updating. This usually takes less than a minute.";
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f0805">
<title>${heading} · Tari Studio</title>
<style>
  :root { color-scheme: dark light; --bg: #0f0805; --ink: #f6eee3; --muted: #b9ab98; --accent: #f59e0b; --card: #1a110b; }
  @media (prefers-color-scheme: light) { :root { --bg: #fdf7ed; --ink: #24170d; --muted: #6f604f; --card: #ffffff; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--bg); color: var(--ink);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width: 100%; max-width: 420px; text-align: center; }
  img { width: 72px; height: 72px; }
  h1 { font-size: 24px; margin: 20px 0 8px; }
  p { color: var(--muted); line-height: 1.55; margin: 0 0 24px; }
  button { appearance: none; border: 0; border-radius: 999px; padding: 12px 28px; min-height: 44px; font: inherit; font-weight: 600;
    background: var(--accent); color: #1a0f05; cursor: pointer; }
  .status { margin-top: 16px; font-size: 13px; color: var(--muted); }
</style>
</head>
<body>
<main>
  <img src="/icons/icon-192.png" alt="" width="72" height="72">
  <h1>${heading}</h1>
  <p>${body}</p>
  <button type="button" id="retry">Try again</button>
  <p class="status" id="status" role="status">${offline ? "We will try again as soon as you are back online." : "Trying again by itself every few seconds."}</p>
</main>
<script>
  (function () {
    var retry = function () { location.reload(); };
    document.getElementById("retry").addEventListener("click", retry);
    window.addEventListener("online", retry);
    ${offline ? "" : "setTimeout(retry, 8000);"}
  })();
</script>
</body>
</html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
