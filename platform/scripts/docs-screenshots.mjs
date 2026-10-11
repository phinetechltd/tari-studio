// Takes the screenshots the user guide (/docs, src/lib/docs.ts) shows, from a
// LOCAL copy with the demo seed, into public/docs/.
//
//   SITE_URL=http://localhost:3410 node scripts/docs-screenshots.mjs [name ...]
//
// It signs in as the seeded demo owner and platform admin (DOCS_OWNER_EMAIL,
// DOCS_ADMIN_EMAIL, DOCS_PASSWORD; the seed's defaults otherwise). Never point it
// at production: it creates Studio projects and asks the AI for a script.
// The web server and the worker must both be running. Names on the command
// line retake only those screenshots.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "public", "docs");
// Admin screens are never public: they go to private-docs/, served only to platform admins (/api/docs/shots).
const OUT_PRIVATE = path.join(root, "private-docs");
const BASE = (process.env.SITE_URL || "http://localhost:3410").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error(`Refusing to run against ${BASE}: screenshots are taken from a local copy only.`);
  process.exit(2);
}
const OWNER = process.env.DOCS_OWNER_EMAIL || "owner@demo.test";
const ADMIN = process.env.DOCS_ADMIN_EMAIL || "platform-admin@demo.test";
const PASSWORD = process.env.DOCS_PASSWORD || process.env.SEED_PASSWORD || "Demo@2026-Agency";
const only = new Set(process.argv.slice(2));
const want = (name) => only.size === 0 || only.has(name);
fs.mkdirSync(OUT, { recursive: true });

const executablePath = process.env.CHROMIUM_PATH || path.resolve(process.env.LOCALAPPDATA ?? "", "ms-playwright/chromium-1243/chrome-win64/chrome.exe");
const browser = await chromium.launch({ executablePath: fs.existsSync(executablePath) ? executablePath : undefined, headless: true });

async function context() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme: "dark" });
  // The essential-cookies notice is a one-time banner; screenshots show the page behind it.
  await ctx.addInitScript(() => {
    try {
      window.localStorage.setItem("cookie-notice-ok", "1");
    } catch {}
  });
  return ctx;
}

async function signIn(page, email) {
  // Wait for the page's script: a click before it loads would submit the form as a plain GET.
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
}

async function shot(page, name, { scrollTo, fullPage = false, dir = OUT } = {}) {
  if (!want(name)) return;
  if (scrollTo) await page.locator(scrollTo).first().scrollIntoViewIfNeeded().catch(() => undefined);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage });
  console.log(`✔ ${name}.png`);
}

/** One element (a quote or a result card), whole, however tall. */
async function shotEl(locator, name) {
  if (!want(name)) return;
  await locator.scrollIntoViewIfNeeded().catch(() => undefined);
  await locator.page().waitForTimeout(800);
  await locator.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`✔ ${name}.png`);
}

const card = (page, text) => page.locator("div.rounded-bl-sm", { hasText: text }).last();

async function open(page, url) {
  await page.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120_000 }).catch(() => page.waitForLoadState("domcontentloaded"));
}

/** A 2-second silent WAV, for the attachments screenshot. */
function silentWav() {
  const bytes = 16000 * 2 * 2;
  const buf = Buffer.alloc(44 + bytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + bytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(bytes, 40);
  const file = path.join(os.tmpdir(), "docs-jingle.wav");
  fs.writeFileSync(file, buf);
  return file;
}

async function newProject(page) {
  await open(page, "/content");
  const before = page.url();
  const button = page.getByRole("button", { name: "New project" }).first();
  await button.waitFor({ timeout: 120_000 });
  await page.waitForTimeout(4000); // the Studio's script must be running before the click counts
  for (let attempt = 0; attempt < 3; attempt++) {
    await button.click();
    const moved = await page.waitForURL((u) => u.href !== before && u.search.includes("project="), { timeout: 30_000 }).then(() => true, () => false);
    if (moved) return;
  }
  throw new Error("Could not start a new Studio project");
}

async function send(page, text) {
  const box = page.locator("#ai-chat-input");
  await box.fill(text);
  await box.press("Enter");
}

try {
  // ── signed out ─────────────────────────────────────────────
  {
    const ctx = await context();
    const page = await ctx.newPage();
    if (want("signup")) {
      await open(page, "/signup");
      await shot(page, "signup");
    }
    await ctx.close();
  }

  // ── the demo owner ─────────────────────────────────────────
  {
    const ctx = await context();
    const page = await ctx.newPage();
    await signIn(page, OWNER);

    if (want("home")) {
      await open(page, "/app");
      await shot(page, "home");
    }

    // Cards in the Studio are taller than a laptop screen: shoot them whole in a tall window.
    await page.setViewportSize({ width: 1280, height: 1600 });
    if (want("studio-quote") || want("studio-ak-model")) {
      await newProject(page);
      await send(page, "/video a tenant tops up a prepaid meter with M-Pesa at her front door, 10 seconds, vertical");
      await page.getByText("Ready to make").first().waitFor({ timeout: 60_000 });
      await shotEl(card(page, "Ready to make"), "studio-quote");
      const model = page.locator('select[id^="model-"]').last();
      await model.selectOption("ak1");
      await page.getByText("AK1 (African Kontent 1)").first().waitFor({ timeout: 30_000 });
      await page.locator('select[id^="language-"]').last().selectOption("sw-en");
      await page.waitForTimeout(1500);
      await shotEl(card(page, "Ready to make"), "studio-ak-model");
    }

    if (want("studio-result")) {
      await open(page, "/content");
      // An earlier project with a finished result.
      const done = page.locator("text=Prompt we sent").first();
      if (!(await done.isVisible().catch(() => false))) {
        const projects = page.locator("aside button, nav button").filter({ hasText: /items?/ });
        const n = await projects.count();
        for (let i = 0; i < n && !(await done.isVisible().catch(() => false)); i++) {
          await projects.nth(i).click().catch(() => undefined);
          await page.waitForTimeout(1500);
        }
      }
      await done.click();
      await shotEl(card(page, "How is it?"), "studio-result");
    }

    if (want("studio-attachments") || want("studio-route")) {
      await newProject(page);
      const input = page.locator('input[type="file"][accept*="video/mp4"]');
      await input.setInputFiles([path.join(root, "public", "showcase", "tari-poster.jpg"), silentWav()]);
      await page.getByText("docs-jingle.wav").first().waitFor({ timeout: 90_000 });
      await page.locator("#ai-chat-input").fill("a 10 second launch video for this poster, upbeat, with my jingle");
      await page.setViewportSize({ width: 1280, height: 800 });
      await shot(page, "studio-attachments", { scrollTo: "#ai-chat-input" });
      await page.setViewportSize({ width: 1280, height: 1600 });
      await page.locator("#ai-chat-input").press("Enter");
      await page.getByText("Ready to make").first().waitFor({ timeout: 60_000 });
      await shotEl(card(page, "Ready to make"), "studio-route");
    }

    if (want("studio-script")) {
      await newProject(page);
      await page.setViewportSize({ width: 1280, height: 2400 });
      await send(page, "/script 20 seconds: a landlord struggles with one shared meter and tenants arguing over the bill, then each tenant gets their own prepaid meter");
      await page.getByRole("button", { name: "Make this video" }).waitFor({ timeout: 240_000 });
      await shotEl(card(page, "Make this video"), "studio-script");
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    if (want("brand-memory")) {
      await open(page, "/app/brands");
      await page.locator('a[href^="/app/brands/"]').filter({ hasNotText: /new/i }).first().click();
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await shot(page, "brand-memory", { scrollTo: "text=What the Studio has learned" });
    }

    if (want("character-ai-pictures")) {
      await open(page, "/app/characters");
      // The first character that still has room for pictures (a full one shows the button disabled).
      const hrefs = await page.locator('a[href^="/app/characters/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))].filter((h) => h && !h.endsWith("/new")));
      let found = false;
      for (const href of hrefs) {
        await open(page, href);
        const button = page.getByRole("button", { name: "Make pictures with AI" });
        if ((await button.count()) && (await button.isEnabled())) {
          await button.click();
          found = true;
          break;
        }
      }
      if (!found) throw new Error("No character with room for more pictures");
      await page.locator('textarea[id$="-ai-prompt"]').fill("smiling at her market stall, head and shoulders, soft daylight");
      await page.getByRole("button", { name: "See the cost" }).click();
      await page.getByRole("button", { name: /Accept and make/ }).waitFor({ timeout: 60_000 });
      await shot(page, "character-ai-pictures", { scrollTo: "text=Accept and make" });
    }

    for (const [name, url] of [
      ["social", "/app/social"],
      ["inbox", "/app/inbox"],
      ["automations", "/app/automations"],
      ["autopilot", "/app/autopilot"],
      ["billing", "/billing"],
      ["assistant", "/app/assistant"],
    ]) {
      if (!want(name)) continue;
      await open(page, url);
      await shot(page, name);
    }
    await ctx.close();
  }

  // ── a platform admin ───────────────────────────────────────
  if (want("platform-blog") || want("platform-ai") || want("platform-queue")) {
    const ctx = await context();
    const page = await ctx.newPage();
    await signIn(page, ADMIN);
    if (want("platform-blog")) {
      await open(page, "/platform/blog");
      await shot(page, "platform-blog", { dir: OUT_PRIVATE });
    }
    if (want("platform-ai")) {
      await open(page, "/platform/ai");
      await shot(page, "platform-ai", { dir: OUT_PRIVATE });
    }
    if (want("platform-queue")) {
      await open(page, "/platform/queue");
      await shot(page, "platform-queue", { dir: OUT_PRIVATE });
    }
    await ctx.close();
  }
} catch (error) {
  console.error("✖", error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
