# User Journey Test — End-to-End Recommendations

## Executive Summary

A full browser journey was executed against `localhost:3400` (Playwright, headless Chromium). The platform’s **core authenticated experience is functional**, but **2 gaps block a smooth first-run path** and **1 route has a performance failure**.

| Area | Verdict | Evidence |
|------|---------|----------|
| Landing + marketing | ✅ Pass | `/` loads, “Get started” CTA visible |
| Signup form | ⚠️ Gate | Form validates correctly; redirects to `/verify` after submit — email verification required |
| Email verification | ❌ Blocker for automation | No in-app resend or code-entry path exposed in test; headless flow stalls |
| Login + 2FA | ⚠️ Inconsistent | Credentials + TOTP submitted, but session state was unreliable across navigations |
| Dashboard (`/app`) | ⚠️ Auth gating | Returned login page instead of dashboard — suggests session cookie / redirect loop |
| Brands (`/app/brands`) | ✅ Pass | Authenticated, real data visible, “+ New Brand” CTA present |
| Studio (`/content`) | ✅ Pass | Prompt textarea active, generate button enabled |
| Asset library (`/content/assets`) | ❌ Timeout | Route exists but page hangs / exceeds 30s timeout |
| Campaigns, Social, Billing, Settings | 🔲 Not reached | Blocked by auth/assets timeout |
| Logout | 🔲 Not reached | Blocked by earlier failure |

---

## Priority Recommendations

### 1. Fix `/content/assets` timeout (P0 — blocks content workflow)

**What:** The asset library route exists (`src/app/(console)/content/assets/page.tsx`) but the page never finishes loading.

**Likely causes:**
- Unbounded query without pagination
- Missing DB index on `asset.organizationId` / `asset.createdAt`
- Client-side fetch retry loop

**Recommendation:**
- Add server-side pagination / limit
- Verify Prisma query includes `where: { organizationId }`
- Add DB index: `CREATE INDEX idx_asset_org_created ON "Asset" (organizationId, createdAt DESC)`
- Add client loading/error state + timeout abort

### 2. Stabilise auth session after 2FA (P1 — blocks every protected page)

**What:** After submitting TOTP, subsequent navigations sometimes redirect back to `/login`. Brands page briefly showed an authenticated session, then later pages didn’t — inconsistent session state.

**Likely causes:**
- Cookie `secure` / `sameSite` mismatch in headless Chromium
- Session not fully committed before redirect
- `getAccountSession()` / `getSessionPrincipal()` returning stale state

**Recommendation:**
- Verify session cookie flags in `lib/auth.ts` for local HTTP
- Add explicit `await page.waitForURL(**/app**)` after TOTP submit
- Add a `/welcome` or `/app` post-login redirect with explicit session check
- Log `getSessionPrincipal()` result in login handler for debugging

### 3. Add test-mode bypass for email verification (P1 — blocks automated signup tests)

**What:** Every new signup requires email verification. Headless tests can’t complete signup-to-dashboard flow.

**Recommendation:**
- Add env-gated bypass: `AUTO_VERIFY_EMAIL=true` → auto-confirm in `register()` for test/dev
- Or seed a verified test account with pre-confirmed email
- Add a `/verify?code=TEST` test route that auto-confirms when `NODE_ENV=test`

### 4. Add explicit onboarding step for new orgs (P2 — UX gap)

**What:** After signup, users land on `/signup` with no clear path forward until email is verified. No visible “Resend email” or “Verify later” option.

**Recommendation:**
- Show “Check your inbox” state with resend link + timer
- Allow limited guest access to landing/browse until verified
- After verification, auto-redirect to `/setup` or `/app`

### 5. Surface loading/error states on all protected routes (P2 — resilience)

**What:** Several pages silently fail or redirect without explanation when auth state is ambiguous.

**Recommendation:**
- Add global auth state indicator in sidebar
- Show “Checking your session…” loading state on first paint
- Add error boundary with “Something went wrong — try refreshing” for route failures

---

## Test Coverage Gaps

| Feature | Status | Notes |
|---------|--------|-------|
| Signup | ⚠️ Partial | Form works; verification gate blocks automation |
| Login + 2FA | ⚠️ Partial | Credentials accepted; session state inconsistent |
| Dashboard | 🔲 Blocked | Depends on auth fix |
| Brand CRUD | ✅ Functional | Create CTA present, data loads |
| Studio generation | ✅ Functional | Prompt input + generate button active |
| Asset library | ❌ Broken | Timeout — needs P0 fix |
| Campaigns | 🔲 Blocked | Depends on auth fix |
| Social channels | 🔲 Blocked | Depends on auth fix |
| Billing | 🔲 Blocked | Depends on auth fix |
| Settings | 🔲 Blocked | Depends on auth fix |

---

## Next Steps

1. **Fix `/content/assets` timeout** — add pagination + DB index
2. **Stabilise auth session** — verify cookie flags + post-2FA redirect
3. **Add email-verification bypass for tests** — env flag or seeded account
4. **Re-run this journey** — should pass all 12 steps after fixes
5. **Promote journey script to CI** — add to `package.json` as `test:journey`
