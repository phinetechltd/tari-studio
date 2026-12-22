// Takes the installed app's screenshots (the install dialog shows them; see
// src/app/manifest.ts) and the phone picture in the "Get the phone app" guide,
// from a LOCAL copy with the demo seed.
//
//   SITE_URL=http://localhost:3420 node scripts/pwa-screenshots.mjs
//
// Signs in as the seeded demo owner (DOCS_OWNER_EMAIL, DOCS_PASSWORD; the seed's
// defaults otherwise). Read only: it opens screens and takes pictures (tips,
// failed results and setup reminders are hidden in the picture, never changed).
// Never point it at production.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = path.join(root, "public", "screenshots");
const DOCS = path.join(root, "public", "docs");
const BASE = (process.env.SITE_URL || "http://localhost:3420").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error(`Refusing to run against ${BASE}: screenshots are taken from a local copy only.`);
  process.exit(2);
}
const OWNER = process.env.DOCS_OWNER_EMAIL || "owner@demo.test";
const PASSWORD = process.env.DOCS_PASSWORD || process.env.SEED_PASSWORD || "Demo@2026-Agency";
fs.mkdirSync(SHOTS, { recursive: true });

const executablePath = process.env.CHROMIUM_PATH || path.resolve(process.env.LOCALAPPDATA ?? "", "ms-playwright/chromium-1243/chrome-win64/chrome.exe");
const browser = await chromium.launch({ executablePath: fs.existsSync(executablePath) ? executablePath : undefined, headless: true });

async function signedIn(options) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...options });
  await ctx.addInitScript(() => {
    try {
      window.localStorage.setItem("cookie-notice-ok", "1");
      // The "Get the app" card would advertise installing inside a picture of the app.
      window.localStorage.setItem("pwa-install-card-dismissed", String(Date.now()));
    } catch {}
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.fill('input[type="email"]', OWNER);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
  return { ctx, page };
}

/** The demo project with the most finished results, so the Studio picture shows real work. */
async function busiestProject(page) {
  const r = await page.evaluate(() => fetch("/api/studio/threads").then((x) => x.json()));
  const threads = (r?.data ?? []).slice().sort((a, b) => (b.clips ?? 0) - (a.clips ?? 0));
  return threads[0]?.id ?? null;
}

/** Picture-only tidying: tips, setup reminders and failed results are hidden, not changed. */
async function tidy(page) {
  await page.addStyleTag({ content: "[data-hint]{display:none!important}" });
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("main [role=note], main li.card")) {
      const text = el.textContent ?? "";
      if (/two-factor/i.test(text) || (el.matches("li.card") && /Failed/.test(text))) el.remove();
    }
  });
}

async function shoot(page, url, file) {
  await page.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120_000 }).catch(() => page.waitForLoadState("domcontentloaded"));
  await tidy(page);
  // Videos and pictures fade in; let them land.
  await page.waitForTimeout(3000);
  await page.screenshot({ path: file });
  console.log(`✔ ${path.relative(root, file)}`);
}

// Phones: 360 x 780 CSS pixels at 3x is 1080 x 2340, a common Android screen.
const phone = await signedIn({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const project = await busiestProject(phone.page);
await shoot(phone.page, project ? `/content?project=${project}` : "/content", path.join(SHOTS, "phone-studio.png"));
await shoot(phone.page, "/content/assets", path.join(SHOTS, "phone-library.png"));
await phone.ctx.close();

// The guide's picture: the home screen with the tab bar, at a size that reads on the page.
const guide = await signedIn({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await shoot(guide.page, "/app", path.join(DOCS, "phone-app.png"));
await guide.ctx.close();

const desktop = await signedIn({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await shoot(desktop.page, project ? `/content?project=${project}` : "/content", path.join(SHOTS, "desktop-home.png"));
await desktop.ctx.close();

await browser.close();
