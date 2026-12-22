/**
 * End-to-end USER JOURNEY: authenticated user path.
 * Uses seeded owner@demo.test account with TOTP 2FA.
 * Tests: login → 2FA → dashboard → brands → Studio → library → campaigns → social → billing → settings → logout.
 */
const { chromium } = require("playwright");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3400";
const OUT = path.resolve(__dirname, "journey");
fs.mkdirSync(OUT, { recursive: true });

const EMAIL = "owner@demo.test";
const PASSWORD = "Demo@2026-Agency";
const TOTP_SECRET = "PN5XPEGTOQ4SWWQ3ASDFG2EV4OY3POYX";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(input) {
  const clean = input.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0, value = 0, bytes = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function totpAt(secretB32, atMs) {
  const counter = Math.floor(atMs / 1000 / 30);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", base32Decode(secretB32)).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(bin % 1000000).padStart(6, "0");
}

let step = 0;
async function shot(page, name) {
  step++;
  const p = path.join(OUT, `${String(step).padStart(2, "0")}_${name}.png`);
  await page.screenshot({ path: p, fullPage: true });
  console.log(`📸 ${step}. ${name} — ${page.url()}`);
}
async function expectText(page, text, label, timeout = 12000) {
  try {
    await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout });
    console.log(`   ✓ ${label}`);
    return true;
  } catch {
    console.log(`   ✗ MISSING: ${label}`);
    return false;
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(25000);
  const failures = [];
  async function nav(url) {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(700);
  }

  // ── STEP 1: Landing ──
  await nav(BASE);
  await shot(page, "landing");

  // ── STEP 2: Login ──
  await nav(`${BASE}/login`);
  await shot(page, "login");
  await page.locator('input[name="email"]').fill(EMAIL);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await shot(page, "login-filled");
  await page.locator('button[type="submit"]').click();
  await page.waitForTimeout(2000);
  await shot(page, "after-login-click");

  // ── STEP 3: 2FA / TOTP ──
  const totpField = page.locator('input[name="totp"], input[name="code"]').first();
  if (await totpField.count()) {
    const code = totpAt(TOTP_SECRET, Date.now());
    console.log(`   TOTP code: ${code}`);
    await totpField.fill(code);
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(2000);
  }
  await shot(page, "post-totp");

  const currentUrl = page.url();
  if (currentUrl.includes("/login") || currentUrl.includes("/verify")) {
    failures.push("Auth failed — still on login/verify page after credentials+TOTP");
  } else {
    console.log(`   ✓ Authenticated — landed on ${currentUrl}`);
  }

  // ── STEP 4: Dashboard ──
  await nav(`${BASE}/app`);
  await shot(page, "dashboard");
  await expectText(page, /welcome|dashboard|overview|get started/i, "Dashboard content");

  // ── STEP 5: Brands ──
  await nav(`${BASE}/app/brands`);
  await shot(page, "brands");
  const createBrandBtn = page.getByRole("button", { name: /new brand|create brand|add brand|\+ ?brand/i }).first();
  if (await createBrandBtn.count()) {
    await createBrandBtn.click();
    await page.waitForTimeout(1000);
    await shot(page, "brand-form");
    await page.locator('input[name="name"]').first().fill("Safari Coffee");
    await page.locator('input[name="tagline"]').first().fill("Kenyan specialty coffee, roasted daily");
    await page.locator('input[name="slug"]').first().fill("safari-coffee");
    await shot(page, "brand-filled");
    await page.getByRole("button", { name: /save|create|submit/i }).first().click();
    await page.waitForTimeout(2000);
    await shot(page, "brand-created");
    const brandOk = await page.getByText("Safari Coffee").first().isVisible().catch(() => false);
    console.log(brandOk ? "   ✓ Brand 'Safari Coffee' created and visible" : "   ✗ Brand NOT visible after save");
    if (!brandOk) failures.push("Brand creation: brand not visible after save");
  } else {
    console.log("   ⚠ No create-brand CTA");
    failures.push("Brand creation: no create-brand CTA");
  }

  // ── STEP 6: Studio ──
  await nav(`${BASE}/content`);
  await shot(page, "studio");
  const promptBox = page.locator("textarea").first();
  if (await promptBox.count()) {
    await promptBox.fill("A bold Instagram poster for Safari Coffee: rich espresso pour, warm brown tones, morning light");
    await shot(page, "studio-prompt-filled");
    const genBtn = page.getByRole("button", { name: /generate|create|make/i }).first();
    if (await genBtn.count()) {
      const disabled = await genBtn.isDisabled();
      console.log(disabled ? "   ⚠ Generate button disabled" : "   ✓ Generate button active");
      await shot(page, "studio-ready");
    }
  } else {
    failures.push("Studio: no prompt textarea");
  }

  // ── STEP 7: Library ──
  await nav(`${BASE}/content/assets`);
  await shot(page, "library");

  // ── STEP 8: Campaigns ──
  await nav(`${BASE}/app/campaigns`);
  await shot(page, "campaigns");
  console.log((await page.getByRole("button", { name: /new campaign|create campaign/i }).count())
    ? "   ✓ Campaign creation available"
    : "   ⚠ No create-campaign CTA");

  // ── STEP 9: Social channels ──
  await nav(`${BASE}/app/social`);
  await shot(page, "social");

  // ── STEP 10: Billing ──
  await nav(`${BASE}/billing`);
  await shot(page, "billing");

  // ── STEP 11: Security / Settings ──
  await nav(`${BASE}/security`);
  await shot(page, "security");
  await nav(`${BASE}/settings`);
  await shot(page, "settings");

  // ── STEP 12: Logout ──
  const signout = page.getByRole("button", { name: /sign out|log ?out/i }).first();
  if (await signout.count()) {
    await signout.click();
    await page.waitForTimeout(1500);
    await shot(page, "signed-out");
  }

  console.log("\n════════════════════════════════════════");
  console.log("JOURNEY RESULT:", failures.length === 0 ? "PASS ✅" : `${failures.length} ISSUE(S) ❌`);
  failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  console.log("Screenshots:", OUT);
  fs.writeFileSync(path.join(OUT, "journey-failures.json"), JSON.stringify({ email: EMAIL, failures }, null, 2));

  await browser.close();
})().catch((e) => { console.error("JOURNEY CRASHED:", e.message); process.exit(1); });
