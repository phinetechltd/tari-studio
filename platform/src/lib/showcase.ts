import { videoCreditsFor, type Pricing } from "./pricing";

/**
 * What the landing page shows, kept as data so page copy is not buried in JSX.
 *
 * Only work made with the Studio:
 *
 *   - **Made with the Studio**: Tari's "Ondokea meter sharing" campaign
 *     (prepaid meters for landlords). The client's own campaign media,
 *     transcoded for the web into public/showcase/ and cut into short loops
 *     in public/showcase/clips/.
 *   - **Storybooks**: "The Curse of the Forgotten City" (FEATURED_STORY),
 *     made with the Studio, its covers, cast and scenes. The page shows no
 *     stock footage.
 *
 * Generations a platform admin pins from the library are added at runtime
 * (GeneratedAsset.showcase, served by src/app/showcase/[id]).
 */

export interface ShowcaseMedia {
  kind: "image" | "video";
  src: string;
  poster?: string;
  title: string;
  caption: string;
  /** Seconds, for videos */
  duration?: number;
  aspect: "square" | "wide";
}

export const CLIENT_CASE = {
  client: "Tari",
  logo: "/showcase/tari-logo.png",
  product: "Tari prepaid meters",
  campaign: "Ondokea meter sharing",
  /** The model the campaign's videos were made with (the owner's account of the campaign, 10 Oct 2026) */
  model: "AK1 (African Kontent 1)",
  summary:
    "Tari sells prepaid electricity meters to landlords with shared-meter rentals. For the " +
    "“Ondokea meter sharing” campaign they made a launch poster and two video ads in the Studio, " +
    "telling the story from the landlord's paperwork to tenants topping up by M-Pesa.",
  media: [
    {
      kind: "video",
      src: "/showcase/tari-ad-24s.mp4",
      poster: "/showcase/tari-ad-24s.jpg",
      title: "Launch ad, 24 seconds",
      caption: "From a landlord buried in shared-bill paperwork to tenants topping up their own meters.",
      duration: 24,
      aspect: "wide",
    },
    {
      kind: "video",
      src: "/showcase/tari-spot-5s.mp4",
      poster: "/showcase/tari-spot-5s.jpg",
      title: "Social spot, 5 seconds",
      caption: "The campaign poster comes to life, then installation and a tenant buying units on her phone.",
      duration: 5,
      aspect: "wide",
    },
    {
      kind: "image",
      src: "/showcase/tari-poster.jpg",
      title: "Launch poster",
      caption: "The campaign key visual with the offer, benefits and contacts.",
      aspect: "square",
    },
  ] satisfies ShowcaseMedia[],
} as const;

/**
 * The African Kontent models, as the landing page and docs describe them. The
 * catalogue rows (AiModel ak1, ak2) and the director's style blends
 * (src/lib/prompt-recipes.ts AFRICAN_MODELS) are the source of truth for what they do.
 * Which provider model each runs on is for platform admins only (Platform admin ->
 * AI & credits); it is never shown on public pages or to customers.
 */
export const AFRICAN_MODEL_CARDS = [
  {
    key: "AK1",
    name: "African Kontent 1",
    style: "Grounded documentary realism: real homes, shops and streets, natural daylight, candid people.",
    lengths: "2 to 30 seconds, with sound",
    bestFor: ["True-story ads and testimonials", "Before-and-after scenes", "Everyday shops, homes and offices"],
  },
  {
    key: "AK2",
    name: "African Kontent 2",
    style: "Vivid Afro-cinematic commercials: bold colour, modern African fashion, music-led pacing.",
    lengths: "2 to 30 seconds, with sound",
    bestFor: ["Launches and promotions", "TikTok and Reels that stop the scroll", "Hero product moments"],
  },
] as const;

/** Languages the director writes speech and on-screen words in (src/lib/prompt-recipes.ts LANGUAGES). */
export const AD_LANGUAGES = ["English (Kenyan)", "Kiswahili", "Kiswahili and English mix", "English (international)", "French", "Chinese (Mandarin)"] as const;

/** The hero's background reel: Nairobi, then scenes from the Tari campaign. */
export const SHOWREEL = { src: "/showcase/showreel.mp4", poster: "/showcase/showreel.jpg" } as const;

export interface Clip {
  src: string;
  poster: string;
  title: string;
  /** What the card says under the title */
  tag: string;
  orientation: "portrait" | "landscape";
}

/** Scenes from the Tari campaign, made in the Studio. */
export const TARI_CLIPS: readonly Clip[] = [
  { src: "/showcase/clips/tari-topup.mp4", poster: "/showcase/clips/tari-topup.jpg", title: "Top up by M-Pesa", tag: "Vertical · Reels", orientation: "portrait" },
  { src: "/showcase/clips/tari-office.mp4", poster: "/showcase/clips/tari-office.jpg", title: "The landlord's problem", tag: "Story ad", orientation: "landscape" },
  { src: "/showcase/clips/tari-handover.mp4", poster: "/showcase/clips/tari-handover.jpg", title: "Meet the meter", tag: "Product reveal", orientation: "landscape" },
  { src: "/showcase/clips/tari-corridor.mp4", poster: "/showcase/clips/tari-corridor.jpg", title: "Happy tenants", tag: "Lifestyle", orientation: "landscape" },
  { src: "/showcase/clips/tari-paperwork.mp4", poster: "/showcase/clips/tari-paperwork.jpg", title: "No more paperwork", tag: "Before & after", orientation: "landscape" },
  { src: "/showcase/clips/tari-mascot.mp4", poster: "/showcase/clips/tari-mascot.jpg", title: "Brand end card", tag: "Mascot · Logo", orientation: "landscape" },
];

/** One of a story's cast, as drawn in its comic edition */
export interface StoryCastMember {
  name: string;
  role: string;
  picture: string;
  about: string;
}

/**
 * "The Curse of the Forgotten City": a storybook VR Labs Africa made with the Studio, in two
 * editions drawn from one story (public/showcase/stories/forgotten-city/). The landing page shows
 * its covers, cast and scenes in place of stock footage: everything here was made with the Studio.
 */
const FC = "/showcase/stories/forgotten-city";
export const FEATURED_STORY = {
  title: "The Curse of the Forgotten City",
  by: "VR Labs Africa",
  logline:
    "Five Nairobi teenagers, their robot KITO and a watchful drongo follow a hologram from an innovation lab, " +
    "across the Great Rift Valley, to a golden city beneath the desert and ruins under the Indian Ocean.",
  editions: [
    { key: "visual", label: "Realistic visual edition", cover: `${FC}/cover-realistic.jpg`, note: "Cinematic stills, two scenes to a page, each with its place and moment." },
    { key: "comic", label: "Comic edition", cover: `${FC}/cover-comic.jpg`, note: "Chapters drawn as panels, with captions, speech bubbles and the cast's own pages." },
  ],
  cast: [
    { name: "Amara", role: "Leader", picture: `${FC}/cast-amara.jpg`, about: "Decides fast and brings everyone with her." },
    { name: "Ekaru", role: "Storyteller", picture: `${FC}/cast-ekaru.jpg`, about: "Carries the carved stone and his grandfather's stories." },
    { name: "Wangari", role: "Engineer", picture: `${FC}/cast-wangari.jpg`, about: "Built KITO, and can wire it into anything." },
    { name: "Otieno", role: "Physics", picture: `${FC}/cast-otieno.jpg`, about: "Reads star maps and glyphs as equations." },
    { name: "Hani", role: "Digital", picture: `${FC}/cast-hani.jpg`, about: "Decodes the hologram and the signals behind it." },
    { name: "KITO", role: "Robot", picture: `${FC}/cast-kito.jpg`, about: "Scanner, sonar and the team's best friend." },
    { name: "Kivuli", role: "The witness", picture: `${FC}/cast-kivuli.jpg`, about: "A fork-tailed drongo who was there 5,000 years ago." },
  ] satisfies StoryCastMember[],
  scenes: [
    { picture: `${FC}/scene-01.jpg`, title: "The holographic discovery", place: "Nairobi innovation lab" },
    { picture: `${FC}/scene-03.jpg`, title: "The glowing cliffside glyphs", place: "Rift Valley escarpment" },
    { picture: `${FC}/scene-05.jpg`, title: "The subterranean city of Khemetra", place: "Grand cavern" },
    { picture: `${FC}/scene-06.jpg`, title: "The ancient console and golden seal", place: "Inner sanctum" },
    { picture: `${FC}/scene-09.jpg`, title: "Presentation at VR Labs Africa", place: "Nairobi auditorium" },
    { picture: `${FC}/scene-11.jpg`, title: "Golden horizon over the coast", place: "Coastal escarpment" },
    { picture: `${FC}/scene-15.jpg`, title: "The sonar grid", place: "Submerged mapping" },
    { picture: `${FC}/scene-16.jpg`, title: "The submerged stone doorway", place: "Gateway to the sunken city" },
  ],
} as const;

export const HOW_IT_WORKS = [
  {
    title: "Describe it, or script it",
    body: "A sentence or two, or type /script for a timed ad script you can edit. Attach photos, a clip or audio if you have them. The quote shows the length, shape and credits before anything is made.",
  },
  {
    title: "Generate",
    body: "AK1 and AK2 video up to 30 seconds with sound, in Kiswahili, English (Kenyan) or the mix. Images in every social shape, with clear text. The AI director writes the production prompt for free.",
  },
  {
    title: "Publish and sell",
    body: "Schedule to Facebook and Instagram with a tracked WhatsApp link, and let auto-replies answer the people who write.",
  },
] as const;

/** The questions, worded with the price list in force. */
export const faqFor = (p: Pricing) => [
  {
    q: "What is a credit?",
    a: `Everything in the Studio is paid with credits from one balance. An image is ${p.imageCredits} credits; video is ${p.videoCreditsPerStep} credits per started ${p.videoStepSeconds} seconds, so a 10-second clip is ${videoCreditsFor(p, 10)} credits. Credits never expire.`,
  },
  {
    q: "How do I pay?",
    a: "By M-Pesa (a prompt on your phone; enter your PIN) or with Paystack: Visa, Mastercard, M-Pesa or Apple Pay on Paystack's secure page. We never ask for your PIN or card number on our own pages.",
  },
  {
    q: "Do plans renew automatically?",
    a: "Plans paid by card renew themselves until you switch renewal off in Billing. Plans paid by M-Pesa run for the month or year you paid for; we remind you three days before they end.",
  },
  {
    q: "What happens to my credits if my plan ends?",
    a: "They stay in your credit balance. A plan ending only stops new monthly credits; you can keep using what you have or top up.",
  },
  {
    q: "Can you make it for me?",
    a: "Yes. Order a done-for-you image or video below, pay for the credits it uses, and follow it on your private order page until the files arrive.",
  },
  {
    q: "Can I use it from Claude, Cursor or my own software?",
    a: "Yes. Make an API key under Settings, then connect any MCP client (Claude Desktop, Claude Code, Cursor, Windsurf) or call the REST API. The assistant can list your brands, describe an ad, show you the quote, generate and post, all as you and only what your role allows. See the guide: Connect AI tools and the API.",
  },
  {
    q: "Can I get captions, a voice-over or music?",
    a: "Yes. Those are priced on request: use “Something else” in the order form and tell us what you need.",
  },
] as const;
