import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

/**
 * Runs public/sw.js in a sandbox with a fake service-worker global, and checks
 * what it does with each kind of request, a share from the gallery, and a push.
 */

const ORIGIN = "https://tari.test";
const SOURCE = readFileSync(path.join(__dirname, "../../public/sw.js"), "utf8");

type Handler = (event: Record<string, unknown>) => void;

function keyOf(input: unknown): string {
  const raw = typeof input === "string" ? input : (input as { url: string }).url;
  return new URL(raw, ORIGIN).href;
}

/** A Cache Storage in memory: enough of caches.open / match / put / keys / delete. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (req: unknown) => store.get(keyOf(req))?.clone(),
      put: async (req: unknown, res: Response) => void store.set(keyOf(req), res),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (req: unknown) => store.delete(keyOf(req)),
      addAll: async () => undefined,
    };
  };
  return { stores, api: { open, keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) } };
}

function load(fetchImpl: (req: unknown) => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const caches = fakeCaches();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const opened: string[] = [];
  const posted: unknown[] = [];
  const windows: Array<{ url: string; focus: () => Promise<void>; postMessage: (m: unknown) => void }> = [];
  const fetchCalls: string[] = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
    skipWaiting: () => undefined,
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }),
      navigationPreload: null,
      pushManager: { subscribe: async () => null },
    },
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (url: string) => void opened.push(url),
    },
    navigator: {},
  };
  const sandbox = {
    self,
    caches: caches.api,
    fetch: (req: unknown) => {
      fetchCalls.push(keyOf(req));
      return fetchImpl(req);
    },
    Response,
    URL,
    console,
  };
  vm.runInNewContext(SOURCE, sandbox, { filename: "sw.js" });

  /** Dispatches a fetch event; returns the response the worker chose, or undefined when it let the browser handle it. */
  async function request(url: string, init: { method?: string; mode?: string; form?: FormData } = {}) {
    let chosen: Promise<Response> | undefined;
    handlers.fetch!({
      request: { url: new URL(url, ORIGIN).href, method: init.method ?? "GET", mode: init.mode ?? "cors", formData: async () => init.form },
      preloadResponse: Promise.resolve(undefined),
      respondWith: (p: Promise<Response>) => (chosen = p),
      waitUntil: () => undefined,
    });
    return chosen ? await chosen : undefined;
  }

  async function dispatch(type: string, event: Record<string, unknown>) {
    const waits: Array<Promise<unknown>> = [];
    handlers[type]!({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }

  return { request, dispatch, caches, shown, opened, posted, windows, fetchCalls };
}

const offline = () => Promise.reject(new TypeError("Failed to fetch"));
/** Objects made inside the sandbox have its own prototypes; compare them as data. */
const plain = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

describe("service worker (public/sw.js)", () => {
  it("leaves the API, media links and other sites to the browser", async () => {
    const sw = load(offline);
    assert.equal(await sw.request("/api/notifications"), undefined);
    assert.equal(await sw.request("/media/abc"), undefined);
    assert.equal(await sw.request("https://cdn.example/x.js"), undefined);
    assert.equal(await sw.request("/api/push/subscriptions", { method: "POST" }), undefined);
  });

  it("shows its own page when a screen cannot load with no connection", async () => {
    const sw = load(offline);
    const res = await sw.request("/content", { mode: "navigate" });
    assert.equal(res?.status, 503);
    assert.match(res!.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(res!.headers.get("cache-control"), "no-store");
    assert.match(await res!.text(), /You are offline/);
  });

  it("says the app is updating when the proxy answers 502 during a deploy", async () => {
    const sw = load(async () => new Response("bad gateway", { status: 502 }));
    const res = await sw.request("/app", { mode: "navigate" });
    assert.match(await res!.text(), /Back in a moment/);
  });

  it("passes pages straight through and never stores them", async () => {
    const sw = load(async () => new Response("<html>home</html>", { status: 200, headers: { "content-type": "text/html" } }));
    const res = await sw.request("/app", { mode: "navigate" });
    assert.equal(await res!.text(), "<html>home</html>");
    for (const store of sw.caches.stores.values()) assert.ok(![...store.keys()].some((k) => k.endsWith("/app")), "the page is not cached");
  });

  it("keeps build files after the first fetch", async () => {
    let calls = 0;
    const sw = load(async () => {
      calls++;
      return Object.defineProperty(new Response("chunk", { status: 200 }), "type", { value: "basic" });
    });
    await sw.request("/_next/static/chunks/app-abc123.js");
    const second = await sw.request("/_next/static/chunks/app-abc123.js");
    assert.equal(await second!.text(), "chunk");
    assert.equal(calls, 1, "the second load came from the cache");
  });

  it("parks files shared from the gallery and sends the person to the Studio", async () => {
    const sw = load(offline);
    const form = new FormData();
    form.append("title", "Sunset");
    form.append("text", "Make this an ad");
    form.append("media", new File([new Uint8Array([1, 2, 3])], "beach.jpg", { type: "image/jpeg" }));
    form.append("media", new File([new Uint8Array([4, 5])], "clip.mp4", { type: "video/mp4" }));
    form.append("media", new File([], "empty.png", { type: "image/png" }));

    const res = await sw.request("/share-target", { method: "POST", form });
    assert.equal(res?.status, 303);
    assert.equal(res!.headers.get("location"), `${ORIGIN}/content?shared=1`);

    const share = sw.caches.stores.get("tari-share")!;
    const meta = (await share.get(`${ORIGIN}/__share/meta`)!.clone().json()) as { title: string; text: string; files: Array<{ name: string; type: string; key: string }> };
    assert.equal(meta.title, "Sunset");
    assert.equal(meta.text, "Make this an ad");
    assert.deepEqual(meta.files.map((f) => [f.name, f.type]), [["beach.jpg", "image/jpeg"], ["clip.mp4", "video/mp4"]], "empty files are skipped");
    const bytes = new Uint8Array(await share.get(`${ORIGIN}${meta.files[0]!.key}`)!.clone().arrayBuffer());
    assert.deepEqual([...bytes], [1, 2, 3]);
  });

  it("a second share replaces one the Studio has not picked up", async () => {
    const sw = load(offline);
    const one = new FormData();
    one.append("media", new File([new Uint8Array([1])], "a.png", { type: "image/png" }));
    one.append("media", new File([new Uint8Array([2])], "b.png", { type: "image/png" }));
    await sw.request("/share-target", { method: "POST", form: one });
    const two = new FormData();
    two.append("media", new File([new Uint8Array([3])], "c.png", { type: "image/png" }));
    await sw.request("/share-target", { method: "POST", form: two });
    const keys = [...sw.caches.stores.get("tari-share")!.keys()].map((k) => k.replace(ORIGIN, ""));
    assert.deepEqual(keys.sort(), ["/__share/file-0", "/__share/meta"]);
  });

  it("shows a push as a notification that opens a screen on this site only", async () => {
    const sw = load(offline);
    const push = (data: unknown) => sw.dispatch("push", { data: { json: () => data, text: () => JSON.stringify(data) } });
    await push({ title: "Your video is ready", body: "Sunset promo", href: "/content?project=p1", tag: "generation.ready" });
    await push({ title: "Sneaky", href: "//evil.example/steal" });

    assert.equal(sw.shown[0]!.title, "Your video is ready");
    assert.equal(sw.shown[0]!.options.body, "Sunset promo");
    assert.equal(sw.shown[0]!.options.tag, "generation.ready");
    assert.deepEqual(plain(sw.shown[0]!.options.data), { href: `${ORIGIN}/content?project=p1` });
    assert.deepEqual(plain(sw.shown[1]!.options.data), { href: `${ORIGIN}/app` }, "another site's link becomes Home");
  });

  it("a tapped notification opens a window, or moves the one already open", async () => {
    const sw = load(offline);
    const tap = () => sw.dispatch("notificationclick", { notification: { close: () => undefined, data: { href: `${ORIGIN}/notifications` } } });
    await tap();
    assert.deepEqual(sw.opened, [`${ORIGIN}/notifications`]);

    const messages: unknown[] = [];
    let focused = false;
    sw.windows.push({ url: `${ORIGIN}/app`, focus: async () => void (focused = true), postMessage: (m) => messages.push(m) });
    await tap();
    assert.ok(focused);
    assert.deepEqual(plain(messages), [{ type: "OPEN", href: `${ORIGIN}/notifications` }]);
    assert.equal(sw.opened.length, 1, "no second window");
  });
});
