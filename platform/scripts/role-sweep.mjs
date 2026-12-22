// Signs in as each seeded demo role on a LOCAL copy, opens every menu link the role
// sees, and tries the pages it should not reach. Fails on a page that errors, a
// visible link that refuses its own role, or a hidden page that lets the role in.
//
//   SITE_URL=http://localhost:3410 node scripts/role-sweep.mjs
//
// Needs the demo seed (npm run db:seed). Never point it at production.

import fs from "node:fs";
import path from "node:path";

import { chromium } from "playwright";

const BASE = (process.env.SITE_URL || "http://localhost:3410").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error(`Refusing to run against ${BASE}: the sweep signs in with demo accounts on a local copy only.`);
  process.exit(2);
}
const PASSWORD = process.env.SEED_PASSWORD || "Demo@2026-Agency";

/** Console pages to try for every role; a role should open the ones in its menu and be refused the rest. */
const PROBES = ["/content", "/app/assistant", "/app/social", "/app/inbox", "/app/automations", "/app/autopilot", "/app/campaigns", "/app/leads", "/app/brands", "/app/characters", "/app/content", "/app/orders", "/app/products", "/app/templates", "/app/team", "/billing", "/setup", "/platform", "/platform/queue", "/platform/blog", "/docs/admin-guide"];

const ROLES = [
  ["owner@demo.test", "Owner"],
  ["approver@demo.test", "Approver"],
  ["designer@demo.test", "Designer"],
  ["marketer@demo.test", "Marketer"],
  ["analyst@demo.test", "Analyst"],
  ["platform-admin@demo.test", "Platform admin"],
];

const executablePath = process.env.CHROMIUM_PATH || path.resolve(process.env.LOCALAPPDATA ?? "", "ms-playwright/chromium-1243/chrome-win64/chrome.exe");
const browser = await chromium.launch({ executablePath: fs.existsSync(executablePath) ? executablePath : undefined, headless: true });
const problems = [];

async function signIn(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 180_000 });
  await page.waitForTimeout(1500);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
}

/** Opens a page; returns how it ended: "open", "refused" (sent away or 404) or "error". */
async function visit(page, url) {
  // Console pages keep polling (notifications), so "network idle" never comes: wait for load, then settle.
  // A dropped connection (a busy dev server recompiling) is retried once; it says nothing about access.
  let res = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 180_000 }).catch(() => null);
  if (!res) res = await page.goto(`${BASE}${url}`, { waitUntil: "load", timeout: 180_000 }).catch(() => null);
  if (!res) return { outcome: "error", status: 0 };
  await page.waitForTimeout(1200);
  const status = res.status();
  const text = await page.locator("body").innerText().catch(() => "");
  if (status >= 500 || /Something went wrong/.test(text)) return { outcome: "error", status };
  const now = new URL(page.url());
  if (status === 404 || now.searchParams.has("denied") || (now.pathname !== url && !now.pathname.startsWith(url))) return { outcome: "refused", status, landed: now.pathname + now.search };
  return { outcome: "open", status };
}

try {
  for (const [email, name] of ROLES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem("cookie-notice-ok", "1");
      } catch {}
    });
    const page = await ctx.newPage();
    await signIn(page, email);
    await page.goto(`${BASE}${name === "Platform admin" ? "/platform" : "/app"}`, { waitUntil: "load", timeout: 180_000 });
    await page.waitForTimeout(1500);
    const menu = [...new Set(await page.locator("nav a[href^='/']").evaluateAll((as) => as.map((a) => new URL(a.href).pathname)))].filter((h) => h !== "/" && !h.startsWith("/docs"));
    const opened = [];
    for (const href of menu) {
      const r = await visit(page, href);
      if (r.outcome !== "open") problems.push(`${name}: menu link ${href} did not open (${r.outcome}${r.landed ? ` → ${r.landed}` : ""}, ${r.status})`);
      else opened.push(href);
    }
    for (const url of PROBES.filter((p) => !menu.includes(p))) {
      const r = await visit(page, url);
      if (r.outcome === "error") problems.push(`${name}: ${url} errored (${r.status})`);
      if (r.outcome === "open" && !(name === "Platform admin" && url === "/docs/admin-guide")) problems.push(`${name}: ${url} is not in the menu but opened`);
    }
    console.log(`✔ ${name}: ${opened.length}/${menu.length} menu pages open; hidden pages checked`);
    await ctx.close();
  }
} catch (error) {
  problems.push(`sweep stopped: ${error.message}`);
} finally {
  await browser.close();
}

if (problems.length) {
  console.error(`✖ role sweep found ${problems.length} problem(s):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("✔ role sweep: every role opens its own pages and is refused the rest");
