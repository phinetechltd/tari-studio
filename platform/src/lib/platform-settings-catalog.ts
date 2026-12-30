/**
 * What a platform admin may set from the console instead of the server's .env.
 *
 * Each entry is named after the environment variable it overrides, so every
 * existing reader (env()) honours it without change. Deliberately absent:
 * DATABASE_URL, AUTH_SECRET and CREDENTIALS_KEY (the dashboard's own secrets
 * are sealed with CREDENTIALS_KEY, so it cannot live in the dashboard),
 * APP_BASE_URL, and REQUIRE_TOTP (a dashboard must not be able to switch off
 * two-factor authentication).
 */

export type PlatformGroup = "ai" | "ai-claude" | "ai-nvidia" | "video" | "social" | "tiktok" | "pinterest" | "mpesa" | "paystack" | "email" | "sms" | "google" | "seo";

export interface PlatformSettingSpec {
  key: string;
  label: string;
  group: PlatformGroup;
  /** Sealed at rest, write-only, shown as a masked hint. */
  secret: boolean;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  help?: string;
  /** Shown only while another setting in the group has one of these values (e.g. a platform's own keys) */
  shownWhen?: { key: string; values: string[] };
  /** A heading the field sits under inside its group (the platform it belongs to) */
  subgroup?: string;
}

export const PLATFORM_GROUPS: Array<{ id: PlatformGroup; name: string; summary: string }> = [
  { id: "ai", name: "Active AI provider", summary: "Which AI runs the Studio chat, captions and WhatsApp replies: Claude, NVIDIA, or both (fallback order)." },
  { id: "ai-claude", name: "Claude (Anthropic)", summary: "The Anthropic key and models for the Claude provider." },
  { id: "ai-nvidia", name: "NVIDIA NIM", summary: "The NVIDIA key, models and endpoint for the NVIDIA provider." },
  { id: "video", name: "Image & video generation", summary: "Pick the service that renders the ads, reels and posters (BytePlus or Higgsfield); only the chosen one's settings show." },
  { id: "social", name: "Meta: Facebook, Instagram, WhatsApp", summary: "The Meta app behind Facebook Login, publishing and the WhatsApp webhook." },
  { id: "mpesa", name: "M-Pesa (Daraja)", summary: "STK push for orders, plans and credit top-ups." },
  { id: "paystack", name: "Paystack", summary: "Cards, M-Pesa and Apple Pay on Paystack's checkout, and card renewals for plans." },
  { id: "email", name: "Email (SMTP)", summary: "Invitations, receipts and notification emails, sent through your SMTP account." },
  { id: "google", name: "Google sign-in", summary: "Lets people sign in or sign up with their Google account. Create an OAuth client in Google Cloud and paste its id and secret here." },
  { id: "sms", name: "SMS (Bonga)", summary: "Urgent notifications by text: failed renewals, plans ending, empty credit balances, AI credits." },
  { id: "tiktok", name: "TikTok", summary: "Post videos and photos to TikTok, and (with TikTok's Business API) answer comments automatically." },
  { id: "pinterest", name: "Pinterest", summary: "Let organisations search their own Pinterest pins and boards for template ideas." },
  { id: "seo", name: "Search engines", summary: "Google Search Console and Bing verification, and the official profiles search engines link to the site." },
];

export const PLATFORM_SETTINGS: PlatformSettingSpec[] = [
  {
    key: "AI_PROVIDER",
    label: "Active provider",
    group: "ai",
    secret: false,
    options: [
      { value: "anthropic", label: "Anthropic (Claude)" },
      { value: "nvidia", label: "NVIDIA NIM" },
      { value: "fixtures", label: "Fixtures (development only)" },
    ],
    help: "The first provider tried. Claude is offered only to the plans you choose in Platform admin → Assistant.",
  },
  {
    key: "AI_FALLBACK_CHAIN",
    label: "Fallback order (both providers)",
    group: "ai",
    secret: false,
    placeholder: "nvidia:nvidia/nemotron-3-super-120b-a12b,anthropic:claude-sonnet-5",
    help: "Optional. Each entry is provider or provider:model, tried left to right when a provider times out. Use this to run NVIDIA first with Claude as the fallback (or the other way).",
  },

  { key: "ANTHROPIC_API_KEY", label: "Anthropic API key", group: "ai-claude", secret: true, placeholder: "sk-ant-api03-…", help: "From console.anthropic.com → API Keys." },
  { key: "AI_MODEL", label: "Claude model", group: "ai-claude", secret: false, placeholder: "claude-sonnet-5" },
  { key: "AI_CHEAP_MODEL", label: "Quick-task model", group: "ai-claude", secret: false, placeholder: "claude-haiku-4-5" },

  { key: "NVIDIA_API_KEY", label: "NVIDIA API key", group: "ai-nvidia", secret: true, placeholder: "nvapi-…", help: "From build.nvidia.com → your account → API keys." },
  {
    key: "NVIDIA_MODEL",
    label: "Chat model",
    group: "ai-nvidia",
    secret: false,
    placeholder: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    help: "The standard-tier model. Kimi K3 (moonshotai/kimi-k3) times out on the trial API; Nemotron models answer in under a second.",
  },
  {
    key: "NVIDIA_QUICK_MODEL",
    label: "Quick & vision model",
    group: "ai-nvidia",
    secret: false,
    placeholder: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    help: "Used for one-line tasks and for reading images (must understand pictures).",
  },
  {
    key: "NVIDIA_BASE_URL",
    label: "Endpoint",
    group: "ai-nvidia",
    secret: false,
    placeholder: "https://integrate.api.nvidia.com/v1",
    help: "Optional. A self-hosted NIM can point here instead of the hosted API.",
  },

  {
    key: "GENERATION_PROVIDER",
    label: "Generation platform",
    group: "video",
    secret: false,
    options: [
      { value: "byteplus", label: "BytePlus ModelArk (Seedream, Seedance) — default" },
      { value: "higgsfield", label: "Higgsfield" },
      { value: "simulator", label: "Simulator (development only)" },
    ],
    help: "New generations go to the platform chosen here. Ones already running finish on the platform that started them.",
  },
  {
    key: "GENERATION_FALLBACK",
    label: "Use the other platform when needed",
    group: "video",
    secret: false,
    options: [
      { value: "on", label: "On: if the chosen platform can't take a request, the other one makes it" },
      { value: "off", label: "Off: the chosen platform only" },
    ],
    help: "Covers a missing key or credits, a model that isn't switched on, a usage cap, a busy service, or a kind of generation the chosen platform doesn't make. The other platform needs its key saved.",
  },
  {
    key: "HF_CREDENTIALS",
    label: "API key",
    group: "video",
    secret: true,
    placeholder: "KEY_ID:KEY_SECRET",
    help: "From console.higgsfield.ai → API keys.",
    subgroup: "Higgsfield",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["higgsfield"] },
  },
  {
    key: "BYTEPLUS_API_KEY",
    label: "API key",
    group: "video",
    secret: true,
    help: "BytePlus console → ModelArk → API Key Management (not an access key ID and secret). Activate the Seedream and Seedance models on the same account.",
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
  },
  {
    key: "BYTEPLUS_BASE_URL",
    label: "Endpoint",
    group: "video",
    secret: false,
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
    placeholder: "https://ark.ap-southeast.bytepluses.com/api/v3",
    help: "Optional. The ModelArk API address for your account's region.",
  },
  {
    key: "BYTEPLUS_IMAGE_MODEL",
    label: "Image model (Seedream)",
    group: "video",
    secret: false,
    placeholder: "dola-seedream-5-5-261028",
    help: "A model id from ModelArk → Model list, or an endpoint id (ep-…).",
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
  },
  {
    key: "BYTEPLUS_VIDEO_MODEL",
    label: "Video model (Seedance)",
    group: "video",
    secret: false,
    placeholder: "dreamina-seedance-2-5-260628",
    help: "Seedance is not covered by BytePlus trial credits; it needs a paid balance.",
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
  },
  {
    key: "BYTEPLUS_VIDEO_AUDIO",
    label: "Video sound",
    group: "video",
    secret: false,
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
    options: [
      { value: "on", label: "On (Seedance 1.5 and later)" },
      { value: "off", label: "Off" },
    ],
  },
  {
    key: "BYTEPLUS_ACCESS_KEY_ID",
    label: "Billing access key ID",
    group: "video",
    secret: true,
    help: "Optional, for keeping the balance in sync. BytePlus console → Identity and Access Management → your user → API access keys. Give it read-only billing access (BillingReadOnlyAccess).",
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
  },
  {
    key: "BYTEPLUS_SECRET_ACCESS_KEY",
    label: "Billing secret access key",
    group: "video",
    secret: true,
    subgroup: "BytePlus ModelArk",
    shownWhen: { key: "GENERATION_PROVIDER", values: ["byteplus"] },
  },

  {
    key: "META_PROVIDER",
    label: "Mode",
    group: "social",
    secret: false,
    options: [
      { value: "graph", label: "Live (Graph API)" },
      { value: "simulator", label: "Simulator (development only)" },
    ],
  },
  { key: "META_APP_ID", label: "Meta app ID", group: "social", secret: false, placeholder: "1234567890123456" },
  { key: "META_APP_SECRET", label: "Meta app secret", group: "social", secret: true, help: "Also verifies every webhook signature." },
  { key: "META_WEBHOOK_VERIFY_TOKEN", label: "Webhook verify token", group: "social", secret: true, help: "Any long random string; paste the same into the Meta app." },
  { key: "META_GRAPH_VERSION", label: "Graph API version", group: "social", secret: false, placeholder: "v23.0" },

  {
    key: "PAYMENT_PROVIDER",
    label: "Mode",
    group: "mpesa",
    secret: false,
    options: [
      { value: "daraja", label: "Live (Daraja)" },
      { value: "simulator", label: "Simulator (development only)" },
      { value: "off", label: "Off (M-Pesa through Paystack only)" },
    ],
    help: "Off hides the M-Pesa phone prompt. Customers still pay by M-Pesa on Paystack's page, so keep Paystack live.",
  },
  {
    key: "MPESA_ENV",
    label: "Daraja environment",
    group: "mpesa",
    secret: false,
    options: [
      { value: "sandbox", label: "Sandbox" },
      { value: "production", label: "Production" },
    ],
  },
  { key: "MPESA_CONSUMER_KEY", label: "Consumer key", group: "mpesa", secret: true },
  { key: "MPESA_CONSUMER_SECRET", label: "Consumer secret", group: "mpesa", secret: true },
  { key: "MPESA_PASSKEY", label: "Passkey", group: "mpesa", secret: true },
  { key: "MPESA_SHORTCODE", label: "Shortcode", group: "mpesa", secret: false, placeholder: "174379" },
  {
    key: "MPESA_TRANSACTION_TYPE",
    label: "Transaction type",
    group: "mpesa",
    secret: false,
    options: [
      { value: "CustomerPayBillOnline", label: "Paybill" },
      { value: "CustomerBuyGoodsOnline", label: "Till (Buy Goods)" },
    ],
  },
  { key: "MPESA_PARTY_B", label: "Till number (Buy Goods only)", group: "mpesa", secret: false },
  {
    key: "PAYSTACK_PROVIDER",
    label: "Mode",
    group: "paystack",
    secret: false,
    options: [
      { value: "paystack", label: "Live (Paystack)" },
      { value: "simulator", label: "Simulator (development only)" },
      { value: "off", label: "Off (M-Pesa only)" },
    ],
  },
  {
    key: "PAYSTACK_SECRET_KEY",
    label: "Secret key",
    group: "paystack",
    secret: true,
    placeholder: "sk_live_…",
    help: "Paystack dashboard, Settings, API Keys & Webhooks. It also signs the webhook: set the webhook URL to /api/webhooks/paystack.",
  },
  {
    key: "PAYSTACK_PUBLIC_KEY",
    label: "Public key",
    group: "paystack",
    secret: false,
    placeholder: "pk_live_…",
    help: "Paystack's public key (pk_…), from the same API Keys page. Safe to show in browsers; the secret key alone charges and signs.",
  },
  {
    key: "PAYSTACK_USD_ENABLED",
    label: "US dollar checkout",
    group: "paystack",
    secret: false,
    options: [
      { value: "false", label: "Off (charge shillings only)" },
      { value: "true", label: "On (customers may choose dollars)" },
    ],
    help: "Switch on only after Paystack has enabled USD for this business and a US dollar bank account is added in the Paystack dashboard. Dollar prices come from the exchange rate in Platform admin, Pricing.",
  },

  {
    key: "EMAIL_PROVIDER",
    label: "Mode",
    group: "email",
    secret: false,
    options: [
      { value: "smtp", label: "Live (SMTP)" },
      { value: "console", label: "Console (development only)" },
    ],
  },
  { key: "SMTP_HOST", label: "SMTP host", group: "email", secret: false, placeholder: "smtp.zoho.com" },
  { key: "SMTP_PORT", label: "Port", group: "email", secret: false, placeholder: "587", help: "587 with STARTTLS, or 465 with TLS on." },
  {
    key: "SMTP_SECURE",
    label: "TLS from the start",
    group: "email",
    secret: false,
    options: [
      { value: "false", label: "No (STARTTLS, port 587)" },
      { value: "true", label: "Yes (port 465)" },
    ],
  },
  { key: "SMTP_USER", label: "Username", group: "email", secret: false, placeholder: "hello@yourdomain.co.ke" },
  { key: "SMTP_PASSWORD", label: "Password", group: "email", secret: true, help: "An app password where the provider offers one." },
  { key: "EMAIL_FROM", label: "From address", group: "email", secret: false, placeholder: "hello@yourdomain.co.ke" },
  { key: "EMAIL_FROM_NAME", label: "From name", group: "email", secret: false, placeholder: "Your product name" },
  { key: "EMAIL_REPLY_TO", label: "Reply-to address", group: "email", secret: false, placeholder: "support@yourdomain.co.ke" },
  {
    key: "SMS_PROVIDER",
    label: "Mode",
    group: "sms",
    secret: false,
    options: [
      { value: "bonga", label: "Live (Bonga SMS)" },
      { value: "console", label: "Console (development only)" },
      { value: "off", label: "Off (no SMS)" },
    ],
  },
  { key: "BONGA_SMS_CLIENT_ID", label: "API client ID", group: "sms", secret: false, help: "From the Bonga SMS portal, API settings." },
  { key: "BONGA_SMS_API_KEY", label: "API key", group: "sms", secret: true },
  { key: "BONGA_SMS_API_SECRET", label: "API secret", group: "sms", secret: true },
  { key: "BONGA_SMS_SERVICE_ID", label: "Service ID", group: "sms", secret: false, help: "The sender ID service to send from." },
  { key: "BONGA_SMS_ENDPOINT", label: "Send endpoint", group: "sms", secret: false, placeholder: "http://167.172.14.50:4002/v1/send-sms", help: "Leave empty for Bonga's default." },
  { key: "GOOGLE_CLIENT_ID", label: "OAuth client ID", group: "google", secret: false, placeholder: "123456789-abc.apps.googleusercontent.com", help: "Google Cloud Console → APIs & Services → Credentials → OAuth client (Web). Add the redirect URI shown on this page." },
  { key: "GOOGLE_CLIENT_SECRET", label: "OAuth client secret", group: "google", secret: true },
  {
    key: "GOOGLE_AUTH_ENABLED",
    label: "Show the Google button",
    group: "google",
    secret: false,
    options: [
      { value: "true", label: "Yes (when the keys are set)" },
      { value: "false", label: "No, hide it" },
    ],
  },
  { key: "SMS_DAILY_CAP", label: "Daily SMS limit", group: "sms", secret: false, placeholder: "300", help: "Across the platform; texts beyond it are logged, not sent." },
];

PLATFORM_SETTINGS.push(
  {
    key: "TIKTOK_PROVIDER",
    label: "Mode",
    group: "tiktok",
    secret: false,
    options: [
      { value: "live", label: "Live (TikTok API)" },
      { value: "simulator", label: "Simulator (development only)" },
      { value: "off", label: "Off (no TikTok)" },
    ],
  },
  {
    key: "TIKTOK_CLIENT_KEY",
    label: "Client key",
    group: "tiktok",
    secret: false,
    help: "developers.tiktok.com → your app → Login Kit and Content Posting API. Redirect URI: /api/channels/tiktok/callback. Until TikTok audits the app, everything it posts is private (Only me).",
  },
  { key: "TIKTOK_CLIENT_SECRET", label: "Client secret", group: "tiktok", secret: true, help: "Also signs TikTok's webhooks: set the webhook URL to /api/webhooks/tiktok." },
  {
    key: "TIKTOK_BUSINESS_APP_ID",
    label: "Business API app ID (comments)",
    group: "tiktok",
    secret: false,
    help: "Optional. business-api.tiktok.com app with comment scopes, for comment auto-replies on TikTok Business accounts. Redirect URI: /api/channels/tiktok/business/callback.",
  },
  { key: "TIKTOK_BUSINESS_SECRET", label: "Business API secret", group: "tiktok", secret: true },
  {
    key: "PINTEREST_PROVIDER",
    label: "Mode",
    group: "pinterest",
    secret: false,
    options: [
      { value: "live", label: "Live (Pinterest API)" },
      { value: "simulator", label: "Simulator (development only)" },
      { value: "off", label: "Off (pasted links only)" },
    ],
  },
  { key: "PINTEREST_APP_ID", label: "App ID", group: "pinterest", secret: false, help: "developers.pinterest.com → My apps. Redirect URI: /api/pinterest/callback." },
  { key: "PINTEREST_APP_SECRET", label: "App secret key", group: "pinterest", secret: true },
  {
    key: "PINTEREST_PARTNER_SEARCH",
    label: "Search all of Pinterest",
    group: "pinterest",
    secret: false,
    options: [
      { value: "off", label: "Off (own pins and pasted links)" },
      { value: "on", label: "On (Pinterest granted partner search)" },
    ],
    help: "Only switch on once Pinterest has given your app access to partner pin search.",
  },
);

PLATFORM_SETTINGS.push(
  {
    key: "GOOGLE_SITE_VERIFICATION",
    label: "Google Search Console code",
    group: "seo",
    secret: false,
    placeholder: "e.g. 3yTzQ…",
    help: "Search Console → Add property → URL prefix → HTML tag: paste only the content=\"…\" value. A DNS TXT record (Domain property) works too and needs nothing here.",
  },
  { key: "BING_SITE_VERIFICATION", label: "Bing Webmaster code", group: "seo", secret: false, help: "Optional. Bing Webmaster Tools → meta tag (msvalidate.01). Bing can also import the site straight from Search Console." },
  {
    key: "SEO_SOCIAL_PROFILES",
    label: "Official social profiles",
    group: "seo",
    secret: false,
    placeholder: "https://www.instagram.com/yourbrand, https://www.tiktok.com/@yourbrand",
    help: "Comma-separated links to the product's own pages. Search engines use them to recognise the brand.",
  },
);

export const PLATFORM_SETTING_KEYS: ReadonlySet<string> = new Set(PLATFORM_SETTINGS.map((s) => s.key));

export function specFor(key: string): PlatformSettingSpec | undefined {
  return PLATFORM_SETTINGS.find((s) => s.key === key);
}

/** Masked hint for a secret: enough to tell which key is loaded, never the key. */
export function maskHint(value: string): string {
  return value.length <= 8 ? "••••••••" : `••••••••${value.slice(-4)}`;
}
