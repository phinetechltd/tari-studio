# Deploying Tari Studio

Two processes share one Postgres database:

| Process | Command | What it does |
|---|---|---|
| web | `npm run start` (port 3400) | Console, landing page, API, webhooks, tracked links |
| worker | `npm run worker` | Publishing, automations, image/video generation, plan renewals and monthly credits, housekeeping |

**The worker must always run.** Without it nothing is published, no automation replies, no generation finishes, and no plan renews or gets its monthly credits. `/api/health` reports `degraded` when queued jobs are more than five minutes overdue.

## 1. Server prerequisites

- Node.js 20 or newer, and Postgres 15 or newer.
- A domain with **HTTPS**. Meta and Safaricom refuse plain-HTTP webhooks and callbacks.
- Pin the database to UTC once: `ALTER DATABASE agency SET timezone TO 'UTC';` (Prisma stores naive UTC; any other zone shifts every schedule).

## 2. Environment

Copy `.env.example` to `.env` on the server and fill it in there. Never copy `.env` between machines.

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the production database |
| `AUTH_SECRET` | `openssl rand -base64 48` |
| `CREDENTIALS_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Back this up.** Losing it makes every stored channel token unreadable. |
| `APP_BASE_URL` | `https://your-domain` (OAuth redirects, webhooks, tracked links and media links are built from it) |
| `REQUIRE_TOTP` | `true` |
| `AI_PROVIDER` / `ANTHROPIC_API_KEY` | `anthropic` and your key |
| `META_PROVIDER` / `META_APP_ID` / `META_APP_SECRET` / `META_WEBHOOK_VERIFY_TOKEN` | `graph` and your Meta app's values |
| `PAYMENT_PROVIDER` + `MPESA_*` | `daraja` with production Daraja credentials |
| `PAYSTACK_PROVIDER` / `PAYSTACK_SECRET_KEY` | `paystack` and your `sk_live_…` key, or `off` to offer M-Pesa only |
| `NEXT_PUBLIC_PRODUCT_NAME` | `Tari Studio` (read at build time) |
| `GENERATION_PROVIDER` / `BYTEPLUS_API_KEY` (or `HF_CREDENTIALS`) | `byteplus` (the default) and your ModelArk key, or `higgsfield` and its key |
| `EMAIL_PROVIDER` | `smtp` |

Production refuses to start a stand-in: `simulator`, `fixtures` or `console` providers throw on first use when `NODE_ENV=production`.

Every provider key except the database, `AUTH_SECRET`, `CREDENTIALS_KEY` and `APP_BASE_URL` can instead be set by a platform admin in the console (*Platform admin → Settings → Deployment keys*), including Paystack.

## 3. Build and migrate

```bash
npm ci
npx prisma migrate deploy
npm run build
npm run check:providers
```

`check:providers` makes one cheap live call to each configured provider (an AI reply, a Meta app token, a Daraja OAuth token, a Paystack transaction list) and exits non-zero if any fails. Never run `prisma migrate reset` or `npm run db:seed` against production.

**First platform admin**: on the server, as the app's user and from the app directory, run `npm run admin:create`. It asks for the email, name and password at the terminal (the password is not echoed and stays out of shell history); run it again with an existing address to make that account an admin or change its password. Then sign in and turn on two-factor sign-in under *Security*: admin settings need it.

## 4. Services (systemd)

`/etc/systemd/system/agency-web.service`:

```ini
[Unit]
Description=Agency platform web
After=network.target postgresql.service

[Service]
WorkingDirectory=/var/www/agency-platform/platform
EnvironmentFile=/var/www/agency-platform/platform/.env
ExecStart=/usr/bin/npm run start
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

`agency-worker.service` is the same with `ExecStart=/usr/bin/npm run worker` and `KillSignal=SIGTERM` (the worker finishes the job in hand before exiting, so a deploy never abandons a post half-published).

## 5. nginx

```nginx
server {
  server_name your-domain;
  client_max_body_size 110m;  # Studio attachments: MP4 clips up to 100 MB
  location / {
    proxy_pass http://127.0.0.1:3400;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  # certbot adds listen 443 ssl and the certificate lines
}
```

## 6. Meta app (Facebook, Instagram, WhatsApp)

1. In developers.facebook.com, create a **Business** app and add **Facebook Login for Business** and **WhatsApp**.
2. Facebook Login → valid OAuth redirect URI: `https://your-domain/api/channels/meta/callback`.
3. Permissions used: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`. Your own Pages work in Development mode. Serving other businesses' Pages needs **Business Verification** and **App Review** for these permissions.
4. WhatsApp → Configuration → Webhook: callback `https://your-domain/api/webhooks/whatsapp`, verify token = `META_WEBHOOK_VERIFY_TOKEN`, then subscribe to **messages**. Every delivery is checked against `META_APP_SECRET`.
5. For each WhatsApp number: in Business Settings create a **System User** with `whatsapp_business_messaging` and `whatsapp_business_management`, generate a permanent token, then paste the **Phone number ID** and that token into *Social → Connect → WhatsApp* in the console. The token is tested before it is stored, and encrypted at rest.
6. **An agency can bring its own Meta app** instead: an Owner saves its app ID, app secret and a verify token under *Settings → Gateways → Social media*. Facebook Login, publishing and WhatsApp sends then run under that app (each channel remembers which app issued its token), and the agency registers the same webhook URL in its own app with its own verify token. A webhook delivery is accepted only if it is signed by the deployment's app or by the own app of the organisation that owns the number it names.

## 7. Paystack (cards, M-Pesa and Apple Pay; plan renewals)

1. In the Paystack dashboard (Settings → API Keys & Webhooks), copy the **secret key** into `PAYSTACK_SECRET_KEY` (or Deployment keys), and set `PAYSTACK_PROVIDER=paystack`.
2. Set the **webhook URL** to `https://your-domain/api/webhooks/paystack`. Every delivery is checked against the secret key (`x-paystack-signature`), and even then only triggers a verify by reference: nothing is marked paid on the webhook's word.
3. Customers come back from Paystack to `/billing` (plans, top-ups) or their order page; both verify the payment immediately, so a payment confirms even if its webhook is lost. The worker also re-verifies checkouts nobody came back from, every minute, and gives up after two hours.
4. Plans paid by card store Paystack's reusable authorization, sealed with `CREDENTIALS_KEY`, and renew by `charge_authorization` when the period ends; a declined card is retried daily three times. Plans paid by M-Pesa never renew themselves; owners get a reminder three days before the end.
5. Prices are set by a platform admin in *Platform admin → Pricing*: plan prices and monthly credits, credits per image and per 5 seconds of video, generations at once, and top-up packs (the smallest sets the pay-as-you-go rate). Saving needs two-factor sign-in and is audited. Until something is saved the defaults in `src/lib/pricing.ts` apply (Higgsfield's plans in shillings: USD × 130 × 1.3, rounded up to KES 50). New prices apply to new purchases; existing subscriptions renew at the price they were bought at until they change plan.

## 7a. TikTok (posting and comment replies)

1. **Posting** (developers.tiktok.com): create an app with **Login Kit** and the **Content Posting API** (Direct Post), scopes `user.info.basic` and `video.publish`. Redirect URI: `https://your-domain/api/channels/tiktok/callback`. Verify your domain (or the `https://your-domain/media/` URL prefix) in the app, because pictures are sent to TikTok as links (`PULL_FROM_URL`); videos are uploaded as files. Put the client key and secret in *Settings → Deployment keys → TikTok* and set Mode = Live.
2. **Audit**: until TikTok audits the app, everything it posts is private (“Only me”), and TikTok refuses other choices with `unaudited_client_can_only_post_to_private_accounts`. Submit the app for audit once you have tested it. TikTok's rules, which the composer follows: show the account being posted to, let the person pick who can see the post from that account's own options (no default), interaction switches start off, branded-content disclosure, and the Music Usage Confirmation line. Posts are labelled as AI-generated (`is_aigc`).
3. **Webhook** (optional, speeds up status): `https://your-domain/api/webhooks/tiktok`. Deliveries are checked against the client secret (`TikTok-Signature`, five-minute window). Publishing does not depend on it: the worker checks each publish's status every few seconds, then minutes, for up to two hours.
4. **Comment replies** (optional): TikTok exposes comments only through the separate **TikTok API for Business** (business-api.tiktok.com), for TikTok **Business** accounts. Create that app with the comment scopes (`video.list`, `comment.list`, `comment.list.manage`), redirect URI `https://your-domain/api/channels/tiktok/business/callback`, and put its app ID and secret in *Settings → TikTok*. On *Social*, each TikTok account then shows **Turn on comment replies**. The worker reads new comments every three minutes and runs the organisation's “Someone comments on a TikTok video” automations (set reply, AI reply using the catalogue, notify the team). Old comments, and the account's own replies, are never answered. These Business API calls follow TikTok's published endpoints but have only been exercised against the simulator: test them with a real Business account before relying on them.
5. Access tokens last a day and are refreshed automatically with the year-long refresh token; a channel whose refresh fails shows as Expired and must be reconnected.
6. **Sign-in with TikTok** (Login Kit): on the same app, register the additional redirect URI `https://your-domain/api/auth/tiktok/callback`. With Mode = Live and the client key and secret set, "Continue with TikTok" appears on the sign-in and sign-up pages. TikTok never shares an email address: an account already linked on someone's *Security* page signs in; a new identity finishes signing up with a real email and password, confirmed by the usual emailed code. The channel-connect flow (*Social*) is separate and asks for `video.publish` there.

## 7b. Pinterest (template sources)

1. developers.pinterest.com → My apps: request `boards:read`, `pins:read` and `user_accounts:read`; redirect URI `https://your-domain/api/pinterest/callback`. Put the app ID and secret in *Settings → Pinterest* and set Mode = Live. Organisations then connect their own Pinterest account from the template editor or the Studio and search their own pins and boards.
2. Searching **all** of Pinterest is a partner-only beta (`/v5/search/partner/pins`). Switch *Search all of Pinterest* on only after Pinterest grants your app that access. Without it, and even with Pinterest off, anyone can paste the link of a public pin (read through Pinterest's oEmbed; pictures are downloaded from `i.pinimg.com` only).
3. Every imported picture keeps a credit link to its pin. Pictures from other people's pins keep a template **private**: they can't be published publicly, and they are never used as a video's starting picture (only as a style reference). Only pins from the organisation's own connected account can go into a public template; ownership is checked with Pinterest at import, never taken from the browser.

## 7c. Templates

Organisations make their own templates (*Templates → New template*): private (their team only) or public (every organisation, once published). Public ones go live at once; a platform admin can hide any of them from the shared list in *Platform admin → Templates*, with a reason the organisation sees. A hidden template stays usable by its own organisation.

## 7d. Google search (SEO)

What the site already does: every public page (home, pricing, sign-up, sign-in, privacy, cookies) has a title and description, a canonical URL, an Open Graph / X card with a branded 1200×630 image (`/og`), and the home and pricing pages carry schema.org data (Organization, WebSite, the app with its plans in KES, FAQ, the showreel video, breadcrumbs). `/sitemap.xml` lists the public pages; `/robots.txt` keeps crawlers out of the console, API, payments and private links; signed-in pages and private links are `noindex` (meta tag and `X-Robots-Tag`). `/manifest.webmanifest` lets phones add the site to the home screen.

1. **Set `APP_BASE_URL` to the live https address** (e.g. `https://tari.studio`, no trailing slash) before building. Every canonical link, sitemap entry and structured-data URL is made from it. A copy whose address is not https (staging, localhost) automatically tells crawlers to stay out (`Disallow: /`) and marks pages `noindex`, so it never competes with the live site.
2. **Google Search Console** (search.google.com/search-console): add a **Domain** property and verify with the DNS TXT record (recommended; covers http/https and www), or a **URL prefix** property with the HTML tag method: paste only the `content="…"` value into *Platform admin → Settings → Deployment keys → Search engines → Google Search Console code*. It is live on the home page within seconds; no rebuild.
3. In Search Console: **Sitemaps** → submit `https://your-domain/sitemap.xml`; **URL inspection** → request indexing of `/` and `/pricing`. Use the Rich Results Test (search.google.com/test/rich-results) on the home page to confirm the structured data.
4. **Bing**: Bing Webmaster Tools can import the site from Search Console, or paste its `msvalidate.01` code under *Search engines*.
5. Add the product's official social pages (Instagram, TikTok, Facebook, LinkedIn) under *Search engines → Official social profiles*; they go into the Organization data so search engines connect them to the site.
6. When public page content changes meaningfully, bump its `updated` date in `src/app/sitemap.ts`.

## 8. Email and SMS notifications

1. **Email**: in *Platform admin → Settings → Deployment keys → Email (SMTP)* set Mode = Live (SMTP), the host, port (587, or 465 with "TLS from the start"), username, password (an app password where offered) and the From address. Production refuses the console stand-in, so invitations and notifications fail loudly until this is set.
2. **SMS**: under *SMS (Bonga)* set Mode = Live, the API client ID, key, secret and service ID from the Bonga portal. Only `status: 222` in Bonga's reply counts as sent. `SMS_DAILY_CAP` (default 300 a day, platform-wide) stops a runaway loop draining the Bonga balance; texts past it are logged as "Not sent". Set Mode = Off to send no SMS at all.
3. *Platform admin → Notifications*: send yourself a test email and SMS, and choose which channels each event uses. By default SMS goes only to urgent events (renewal failed, plan ending, credits used up, AI credits low or exhausted). People choose their own email/SMS for ordinary events in *Profile*; essential ones cannot be switched off. Every message, sent or not, is in the delivery log with the reason.
4. Emails and SMS are sent by the **worker** (`notify.deliver` jobs), so it must be running. Failures are retried three times, then shown as Failed with a Retry button.

## 9. AI credits and models

1. Higgsfield has no balance API. After buying credits on console.higgsfield.ai, record the top-up in *Platform admin → AI & credits* (credits, US$ paid, purchase date: credits expire a year after purchase). Each finished render subtracts what Higgsfield's estimate endpoint said it would cost; failed, blocked and cancelled renders cost nothing. Use **Match the Higgsfield console** now and then to correct drift.
2. Set the **low balance** alert and, optionally, monthly budgets for Higgsfield credits and text AI (US$). They only alert (in the app, by email, and SMS for low credits); customers are never stopped by a budget, only by Higgsfield itself refusing (which also alerts, once a day).
3. **Models**: Soul 2 (images) and Seedance 2.5 (video) are on by default at the price list's rates. Kling 3.0 and Hailuo 2.3 are in the catalogue switched off: set their price per started 5 seconds, then switch them on. Each mode has one default; image and video always keep at least one enabled model. Changing models or prices needs two-factor sign-in and is audited.
4. Each organisation's plan sets a monthly **AI writing allowance** (captions, replies, briefs; `aiCreditsMicros` in *Organisation → Limits*). Reaching it tells the owners once and refuses further AI writing until the 1st. AI is platform-managed: every organisation runs on these keys, and agencies cannot enter their own AI or Higgsfield keys — they only manage their own social media apps under *Settings → Gateways → Social media*.
5. **The in-app assistant** (*Assistant* in the console) helps each person fill in brands from a photo, create characters, templates and products, and prepare prompts for the Studio. It runs on the deployment's own AI keys, metered into the same monthly AI writing allowance, and comes in two tiers: standard for everyone, premium for teams with an active plan or a credit purchase in the last 90 days. Changing it never saves anything on the model's word: tools that write only make a proposal the person must press Apply on. A platform admin manages its name, persona (style only — the fixed safety rules are code), per-tier model and daily quotas, and the on/off and premium-only switches per tool in *Platform admin → Assistant*; changes need two-factor sign-in and are audited.

6. **Text AI prices**: Claude models are priced from their list prices. Models without one (the NVIDIA-hosted ones) are metered at US$0 and shown as *unpriced* under *AI & credits → Alerts → Text AI prices*. Enter what your provider charges per million tokens so their calls count towards allowances and the text budget (new calls only).

## 9a. The Studio's prompt director and memory

1. **Prompt director.** Before an image or video is made, the worker asks the text AI (the deployment chain above, standard tier) to rewrite the person's words into a production prompt for the model that will make it, following a recipe per output kind (`src/lib/prompt-recipes.ts`). It uses the brand (voice, colours, audience, look, always/never), product, characters, template recipe, the quote's *Look and feel* choices, what the Studio has learned about the brand, and the project's earlier requests. It is free to customers (logged in AiUsage as `prompt_director`, never counted against the allowance) and never blocks a generation: when AI is off, slow (60 s), refused or unusable, the composed prompt is sent instead. Each result shows *Prompt we sent* and who wrote it. *Use my exact words* on a quote skips it.
2. **Template recipes.** A template's prompt may contain slots (`{{idea}}`, `{{brand}}`, `{{slogan}}`, `{{product}}`, `{{product_details}}`, `{{colours}}`, `{{character}}`, `{{audience}}`), filled from what the person picked; empty slots drop out.
3. **Memory.** A Studio project remembers its last pickers and choices and a short note of what has been decided, so follow-ups ("same but at night") build on earlier results. Thumbs up or down with a reason, and *Keep*, teach the brand: a few minutes later the worker rewrites the brand's learned notes (`brand_memory`, free), shown and editable under *Brands → What the Studio has learned*; the team's own notes there are never changed. The assistant sends the newest 40 messages of a chat and folds older ones into a summary (`assistant_summary`, free).
4. All of this runs in the **worker**; without it nothing is directed, learned or summarised.
5. **Language.** *Language of speech and on-screen words* on a quote (English (Kenyan), Kiswahili, Kiswahili and English mix, English, Chinese, French) tells the director and the model what to deliver. The app itself stays in English.
6. **Quality asks.** Every composed prompt ends with natural hands (five fingers) and exact, legible words, and the director has the same rules plus a negative prompt where the model takes one (Qwen). *Ideogram 4 (clear text)* is the model to pick for posters with headlines, prices and contacts.
7. **Scripts.** `/script 30 seconds: …` has the director write a timed ad script (scenes, lines, voice-over, sound, on-screen words) for free. People can correct any word, then *Make this video*: the quote follows the script and the director uses it verbatim. A video without a script gets one written by the director, shown under *Script* on the result.
8. **African models.** *AK1 (African Kontent 1)* runs on Wan 3.0 (documentary realism, 2–30 s) and *AK2 (African Kontent 2)* on Seedance 2.5 (Afro-cinematic, 4–30 s); the director adds African scenes, people, language and accents for both. They are on by default at the price list's rates; set their own price in *AI & credits* if Wan or Seedance cost differs.

## 9b. Attachments, and AI pictures for characters and templates

1. **Attachments.** The Studio's paperclip takes PNG, JPEG or WebP pictures (10 MB), MP4 clips (100 MB) and WAV audio (20 MB), up to 10 files per message; clips and audio may add up to 30 seconds each. Files are kept under `storage/studio/<org>/<project>/`. They pick the kind of generation: pictures for a picture → *Image from your pictures* (Qwen Image 3); a clip → *Change your video* (Seedance video edit, at the clip's length); one picture for a video → first frame; several pictures or audio → *Video from your references*. Higgsfield's upload takes MP4 and WAV only, so other formats are refused before upload. nginx must allow the size: `client_max_body_size 110m;` on the app's server block.
2. **AI pictures.** Characters, organisation templates and platform templates have *Make pictures with AI*: the person describes the picture, sees the credits and accepts or cancels. A character's current pictures are sent as references so the face stays the same. Finished pictures are added to the character (up to 6) or the template's pack (up to 24, captioned "Made with AI"); platform templates are paid from the platform admin's own organisation.
3. Migration `20261010090000_attachments_african_models` adds the attachment table and the AK1, AK2, Ideogram 4 and Qwen Image 3 catalogue rows (existing rows are left alone), and gives Seedance 2.5 the reference and edit workflows; `20261010150000_african_models_order` lists AK1 and AK2 after Seedance, so a video default that is switched off passes back to Seedance; `20261010170000_african_kontent_labels` names them AK1 (African Kontent 1) and AK2 (African Kontent 2).

## 9c. The work queue and generation limits

1. **Worker concurrency.** The worker runs several tasks at once (`WORKER_CONCURRENCY`, default 4, at most 16) and always keeps one slot for quick tasks (progress checks, notifications, publishing), so slow AI work (the prompt director, scripts, brand memory) never blocks them. Set it in the worker's environment and restart `tari-worker`.
2. **Generation limits.** How many generations render at once, across the platform and per model, is set in *Platform admin → Tasks & schedules* (defaults: `GENERATION_MAX_RUNNING`, else 12; `GENERATION_MAX_PER_MODEL`, else 4). Keep them at or below what the Higgsfield plan allows at once. A generation that finds its model full is never failed: it waits in the queue ("In the queue" for the person), tries again every 15 seconds, and is refunded only if it could not start within 2 hours. A slot older than 45 minutes stops counting, so a lost generation cannot block the queue.
3. *Tasks & schedules* also shows running and scheduled tasks, generations by stage, the Autopilot schedule, and tasks that ran out of attempts (with Retry). Changing limits needs two-factor sign-in and is audited.
4. **Admin docs.** The admin guide at `/docs/admin-guide` and its screenshots (in `private-docs/`, served by `/api/docs/shots/…`) are shown only to a signed-in platform admin; guests get a 404. Keep admin screenshots out of `public/`.
5. **Blog drafts.** `npm run blog:seed -- --update-drafts` refreshes launch posts that are still unedited drafts with the current wording; published or edited posts are never touched.

## 9d. The phone app (PWA) and push notifications

1. **Nothing to configure.** The site installs as an app from the browser (`src/app/manifest.ts`, `public/sw.js`). It needs HTTPS (already the case behind certbot); on plain HTTP only `localhost` can install it. The guide for users is `/docs/install-app`.
2. **Push keys.** The VAPID key pair is made on first use and stored encrypted (PlatformSetting `webPushVapid`, sealed with `CREDENTIALS_KEY`). Without `CREDENTIALS_KEY`, push is unavailable and Profile says so. Never delete that row or change `CREDENTIALS_KEY` lightly: every phone would have to turn notifications on again. Pushes are sent by the worker (`push.send`, "Phone notification" in Tasks & schedules); every bell notification is also pushed to the phones its person turned on. A phone the push service reports gone (404/410) is removed by itself; each person keeps at most 20 devices; signing out turns notifications off on that phone.
3. **Updates.** Bump `VERSION` in `public/sw.js` whenever that file changes; open apps then show "A new version of the app is ready" with **Reload**. Build files are content-hashed, so normal deploys need no change there. `/sw.js` is served with `Cache-Control: no-cache` (next.config.ts); if a CDN is ever put in front, keep that header.
4. **What is cached on phones.** Only build files (`/_next/static`), icons and brand art. Pages, API answers and media are never stored; with no connection (or nginx answering 502–504 during a restart) the worker shows its own "offline" or "back in a moment" page and retries.
5. **Sharing to the app.** Android's Share menu lists the installed app. Shared files go to `POST /share-target`, which the service worker answers itself (files wait in a cache until the Studio picks them up); the server route only redirects, for a share that arrives before the worker runs.
6. **Icons and screenshots.** `npx tsx --tsconfig scripts/tsconfig.json scripts/pwa-icons.tsx` remakes the icons in `public/icons/` from `src/app/icon.png`; `SITE_URL=http://localhost:3420 node scripts/pwa-screenshots.mjs` retakes the install-dialog screenshots (`public/screenshots/`) and the guide's phone picture from a local seeded copy (never production).

## 10. Launch checklist

The *Organisations* page shows a **Ready for customers?** card until each item is true: HTTPS `APP_BASE_URL`, `CREDENTIALS_KEY` set, live payments, live generation, live AI, SMTP email, Bonga SMS (or SMS off), a Higgsfield top-up recorded and a low-credit alert set. Before going live also:

- `npm run verify` (typecheck, unit tests, encoding, brand, permissions, **links**, integration) passes.
- `npm run crawl -- http://localhost:3400` against a seeded copy reports no broken pages or files.
- `npm run build` succeeds on the build machine.

## 11. After deploying

- `curl https://your-domain/api/health` should return `"status":"ok"`, with the worker reported ok.
- Platform admin → Settings → Deployment keys → **Test connections** (AI, Meta, M-Pesa, Paystack, email, SMS, image & video).
- Platform admin → Notifications → send a test email and SMS.
- Social → Test connection on each channel.
- `curl -sI https://your-domain/sw.js` shows `Cache-Control: no-cache`, and `/manifest.webmanifest` loads; on a phone, Profile → Notifications on this phone → **Send a test** arrives.
- Back up the database nightly (`pg_dump`) and the `STORAGE_DIR` folder, which holds generated media.

## 12. Accounts, sign-in and recovery

People create their own accounts at `/signup` and confirm their email with a 6-digit code or the emailed button before they can sign in. A new account has no team until it creates one (`/welcome`) or accepts an invitation. Passwords are recovered at `/forgot-password` by an emailed code or link, or by a text to a phone the person has confirmed in their profile. Codes live 15 minutes, allow five tries and work once; they are stored only as hashes.

1. **Email is required for all of this.** Without live SMTP, nobody can sign up or recover a password (production refuses the console stand-in). Set it under *Platform admin → Settings → Email (SMTP)*, or in `.env`. For a Gmail sender: host `smtp.gmail.com`, port `465`, "TLS from the start" on, username the full Gmail address, **an app password** (Google Account → Security → 2-Step Verification → App passwords; never the normal password), From name `Tari Studio`, From address and reply-to the same Gmail address. The password is sealed at rest, shown only as `••••last4`, and must never be committed. If it was ever pasted into a chat or a ticket, create a new one and revoke the old.
2. **SMS codes** use the same Bonga setup as notifications and reach Kenyan numbers only. They are rate-limited per person and per number, but each one costs money, so watch the Bonga balance and `SMS_DAILY_CAP` does **not** apply to codes.
3. **Google sign-in** (optional): in Google Cloud Console create an OAuth client of type *Web application*, add the authorised redirect URI `https://your-domain/api/auth/google/callback`, then paste the client ID and secret into *Platform admin → Settings → Google sign-in*. The Google buttons on the sign-in and sign-up pages appear only once both are saved. A Google email that matches an existing account links to it; anyone with an authenticator app set up must still sign in with password and code.
4. **Roles**: Owners manage members under *Team* (role, extra permissions, suspend, remove); every person sees all of their teams under *My teams* and can leave one. A team always keeps one active Owner.
5. Legal pages `/privacy` and `/cookies` are drafts written for the Kenya Data Protection Act: have a lawyer review them before launch and keep them in step with what the platform really does.

## 13. Operating notes

- `GET /api/health` is public and reports only up/down, the database and the job queue. Send the header `x-health-token: <HEALTH_TOKEN>` (set `HEALTH_TOKEN`) to see which providers are live.
- The server validates its configuration at start (`src/instrumentation.ts`); a bad `AUTH_SECRET` or `DATABASE_URL` stops the deploy instead of failing on the first request.
- nginx: turn on `gzip on;` for text, JSON and SVG; serve `/_next/static/` with `Cache-Control: public, max-age=31536000, immutable` (Next sets it; do not strip it); allow `client_max_body_size 110m;` for uploads (Studio clips are up to 100 MB); keep TLS and HSTS in the server block (certbot). The app sets its own security headers and a Content-Security-Policy.
- Backups: `pg_dump` nightly and a copy of `STORAGE_DIR`; keep at least 14 days. To restore: stop the web and worker services, `createdb` a fresh database, `psql` the dump into it, restore `STORAGE_DIR`, run `npx prisma migrate deploy`, start the services, then check `/api/health`. Test a restore before you need one.
- Logs go to the service output (`journalctl -u agency-web -u agency-worker`); rotate them with the journal's size limit (`SystemMaxUse=`).

## 14. The public API and the MCP server

Customers can let AI assistants and their own software act in their team. Nothing to configure on the server: it runs inside the web process and needs no new environment variable.

- **API keys** are made in *Settings → API & AI access* (`/settings/api-keys`), one per tool, by any member of a team (platform mode has none). Only the SHA-256 of a key is stored (`ApiKey` table, migration `20261103120000_api_keys`); the key is shown once. A key acts as its owner, in that team, with their role, narrowed to reads for a *Read only* key; it never satisfies the two-factor check, so connecting channels, approving content and managing people stay with signed-in people. Removing the member, suspending the team, revoking or expiring the key all take effect on the next request. Each key is limited to 300 requests a minute (`API_KEY_RATE` in `src/lib/api.ts`). Creating and revoking keys is audited (`API_KEY_CREATE`, `API_KEY_REVOKE`).
- **Every existing route** accepts `Authorization: Bearer tsk_…` as an alternative to the session cookie (the cross-site check is skipped for a key, since no cookie is involved). The curated public surface is `/api/v1/**`, declared once in `src/server/public-api.ts`, with its OpenAPI document at `/api/v1/openapi.json`.
- **The MCP server** is `POST /api/mcp` (Streamable HTTP, stateless, JSON answers), built from the same table (`src/server/mcp.ts`). Each request gets only the tools its key's owner may use. `GET /api/mcp` describes how to connect. Clients that cannot send headers use `npx mcp-remote <url> --header "Authorization: Bearer …"`; the user guide is `/docs/connect-ai-tools`.
- **After deploying**: `curl -s https://your-domain/api/mcp` lists the tools; `curl -s https://your-domain/api/v1/openapi.json | head -c 300` shows the document; a request to `/api/v1/me` without a key answers 401. Make a key in the console and run `curl https://your-domain/api/v1/me -H "Authorization: Bearer tsk_…"` to see who it acts as.

## 15. Story Studio

Stories are developed by the **worker** (`story.directions`, `story.develop`), so it must be running; a story whose writer cannot finish ends `FAILED` with a reason and a Try again button, never stuck. Migration `20261107120000_story_studio` adds `Story` and `StoryScene`. Writing uses the plan's AI writing allowance (AiUsage features `story_directions`, `story_develop`, `story_scene`); producing a scene creates an ordinary Studio quote, so credits, refunds and generation limits work as they always have. The roadmap for the rest of the creative platform, and what needs third-party approval, is in `docs/creative-platform-roadmap.md`.

**Films** (`story.assemble`, src/server/film.ts) are joined by the worker with **ffmpeg and ffprobe**, which must be installed on the server (`sudo apt install ffmpeg`; `FFMPEG_PATH` and `FFPROBE_PATH` override the binaries). Without them a film fails with a message saying so; nothing else depends on ffmpeg. Burned-in captions need ffmpeg built with libass (the Ubuntu package is). Films are written under `STORAGE_DIR/films/<org>/<story>/` with their `.srt` and `.vtt`, and saved as library assets (model `tari/film-assembly`, no credits). Migration `20261109120000_story_film` adds `Story.film` and `StoryScene.edit`.

