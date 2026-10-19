/**
 * Launch posts for the public blog, loaded as DRAFTS by `npm run blog:seed`
 * (scripts/seed-blog-posts.ts) into the operator organisation. A platform admin
 * reads each one in Platform admin -> Blog and publishes it. Posts that already
 * exist (same slug) are never overwritten, so editing a post in the console is safe.
 *
 * Facts only: no invented customers, statistics or prices. Credit costs are
 * described as the Studio shows them, and readers are sent to /pricing for
 * today's rates.
 */

import { STORY_POSTS } from "./blog-posts-storytelling";
import { OCT_2026_POSTS } from "./oct-2026";

export interface SeedPost {
  slug: string;
  title: string;
  excerpt: string;
  /** A category name; missing categories are created (descriptions: OCT_2026_CATEGORIES) */
  category: string;
  coverImageUrl: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  body: string;
}

/** The launch posts about the product (the storytelling and future-of-work posts follow; see STORY_POSTS). */
export const LAUNCH_POSTS: SeedPost[] = [
  {
    slug: "meet-ak1-and-ak2-african-kontent-video-models",
    title: "Meet AK1 and AK2: video models tuned for African Kontent",
    excerpt: "AK1 (African Kontent 1) and AK2 (African Kontent 2) make video ads that look, sound and speak like the markets they are for.",
    category: "Product news",
    coverImageUrl: "/showcase/tari-ad-24s.jpg",
    seoTitle: "AK1 and AK2: AI video models for African ads",
    seoDescription: "What AK1 (African Kontent 1) and AK2 (African Kontent 2) are, how they differ, and when to use each one for your next video ad.",
    seoKeywords: ["AK1 video model", "AK2 video model", "African AI video", "AI video ads Kenya", "African Kontent"],
    body: `Most AI video models learned what a shop, a street or a family looks like from footage shot far from Nairobi, Kisumu or Lagos. Ask them for "a woman topping up electricity on her phone" and you often get a kitchen, an accent and a phone that no customer of yours would recognise.

**AK1 (African Kontent 1)** and **AK2 (African Kontent 2)** are the Studio's answer. They are two video models, each paired with a set of instructions our AI director adds to every request, so the scene, the people, the language and the accent fit an African audience from the first frame.

## AK1: grounded and real

The director steers AK1 towards documentary realism: real homes, shops, offices and streets, natural equatorial daylight, handheld or eye-level camera work and candid moments. Think painted walls, mabati roofs, busy counters and people who look like your customers.

Use AK1 when the ad should feel like a true story:

- a landlord explaining a problem in her own office
- a mama mboga greeting customers at dawn
- a before-and-after that has to be believable

AK1 makes clips from 2 to 30 seconds, with sound. The launch ad for Tari's "Ondokea meter sharing" campaign on our home page was made with AK1.

## AK2: bold and cinematic

With AK2 the director goes the other way: saturated colour built on your brand palette, confident people in modern African fashion with kitenge and Ankara accents, dynamic camera moves and music-driven pacing in the spirit of Afrobeats and Gengetone.

Use AK2 for launches, promotions and anything that should stop the scroll on TikTok or Reels. It makes clips from 2 to 30 seconds, with sound.

## Language and accent

Both models take the language you pick on the quote: English as Kenyans speak it, Kiswahili, the everyday Kiswahili and English mix, international English, French or Mandarin Chinese. The director writes every spoken line and every word on screen in that language, and keeps brand names, prices and phone numbers exactly as you typed them.

## How to try them

1. Open the Studio and describe your ad, or type \`/script\` first to have the director write a timed script.
2. On the quote, open **Model** and pick *AK1 (African Kontent 1)* or *AK2 (African Kontent 2)*.
3. Pick a language under **Look and feel**, check the credits, and press **Generate**.

Nothing is charged until you press Generate, and the quote always shows the credits first. See [pricing](/pricing) for today's rates.`,
  },
  {
    slug: "from-script-to-screen-30-second-ad",
    title: "From script to screen: write a 30-second ad with the AI director",
    excerpt: "Type /script, read the scenes, fix any word, then make the video. Here is how a 30-second ad comes together in the Studio.",
    category: "Guides",
    coverImageUrl: "/showcase/clips/tari-office.jpg",
    seoTitle: "How to write a 30-second video ad script with AI",
    seoDescription: "Use the Studio's /script command to get a timed ad script with scenes, dialogue, voice-over and on-screen text, then turn it into a video.",
    seoKeywords: ["video ad script", "30 second ad script", "AI script writer", "ad script Kenya", "Swahili ad script"],
    body: `A good short ad is a story in three moves: a problem people recognise, the moment your product changes it, and a clear next step. The Studio's AI director can write that story for you before a single credit is spent.

## 1. Ask for a script

In the Studio, start your message with \`/script\` and say what the ad is for and how long it should be:

> /script 30 seconds: a landlord struggles with one shared meter and tenants arguing over the bill, then each tenant gets their own meter and peace returns

Pick your brand, product and characters in the bar above the chat first, and the director uses them. Writing scripts is free. It takes about a minute, because the director thinks through the timing, so you will see a "Writing the script" card while it works.

## 2. Read it scene by scene

The script comes back as timed scenes. Each one says what we see, who speaks and their exact line, any voice-over, the sound, and the words on screen. A 30-second script usually has four or five scenes that join up and fill the time: the struggle, the turning point, the impact on real people, and a call to action with your tagline.

The director only uses facts you gave it. If you did not give a price or a phone number, it leaves them out rather than inventing one.

## 3. Fix any word

Press **Edit words** to change a line of dialogue, the voice-over, the sound or the words on screen. On-screen words are worth checking letter by letter: "KES 4,750", a phone number, your web address. Whatever you type is what the model is asked to show.

## 4. Make the video

Press **Make this video**. You get a normal quote: the length follows your script, and you can pick the model (AK1 for grounded realism, AK2 for a bold commercial look) and the language. The quote shows the credits. Press **Generate** when you are happy.

The director then uses your approved script exactly as written: same scenes, same timings, same lines. When the video is ready, open **Script** under it to see what it was made from.

## Tips

- **One idea per ad.** Thirty seconds is short. Pick the single change your product makes.
- **Say the language.** Choose Kiswahili, English (Kenyan) or the mix on the quote, and every spoken line follows it.
- **Keep on-screen text short.** A headline, a price and a contact are plenty.`,
  },
  {
    slug: "ads-in-kiswahili-english-kenyan-and-more",
    title: "Ads in Kiswahili, English (Kenyan) and the mix your customers speak",
    excerpt: "Pick the language of every spoken line and every word on screen. The app stays in English; your ad speaks your market.",
    category: "Guides",
    coverImageUrl: "/showcase/clips/tari-topup.jpg",
    seoTitle: "Make AI video ads in Kiswahili and Kenyan English",
    seoDescription: "Choose Kiswahili, English (Kenyan), the Kiswahili and English mix, French or Chinese for the dialogue, voice-over and on-screen text of your AI ads.",
    seoKeywords: ["Swahili video ad", "Kiswahili AI", "Kenyan English ad", "Sheng ad", "multilingual AI ads"],
    body: `People buy from brands that sound like them. A voice-over in the wrong accent, or a slogan in stiff textbook Kiswahili, tells a customer the ad was not made for them.

## Six languages, chosen per ad

On every quote, open **Look and feel** and set **Language of speech and on-screen words**:

- **English (Kenyan)**: English as Kenyans speak it, with natural Kenyan accents
- **Kiswahili**: clear Kiswahili as spoken in Kenya
- **Kiswahili and English (Kenyan mix)**: the everyday switching between the two, the way people talk in Nairobi
- **English (international)**: a neutral accent for audiences outside East Africa
- **French**
- **Chinese (Mandarin)**, with on-screen words in Simplified characters

When you leave it empty, the director uses English as Kenyans speak it, unless you write your idea in another language, in which case it follows you.

## What changes, and what does not

The language applies to every spoken line, the voice-over, any song and every word on screen. The director writes the prompt for the model in English and puts the spoken lines and on-screen words in quotation marks, in your language, so the model knows exactly what to say and show.

Some things never change: your brand and product names, prices, phone numbers and web addresses stay exactly as you typed them.

The Studio itself, its buttons and menus, stays in English for now.

## Scripts in your language

The language you picked also shapes \`/script\`. Ask for a 30-second script after choosing *Kiswahili and English (Kenyan mix)* and the dialogue comes back mixed the way people actually talk, ready for you to read and correct before anything is made.

## Pictures too

The same choice applies to words inside pictures: a poster headline in Kiswahili, a price tag in French. For posters with a lot of text, pick *Ideogram 4 (clear text)* as the model; it is built for sharp, correctly spelled lettering.

## A tip on accents

Pair the language with the right model. AK1 (African Kontent 1) keeps speech grounded and conversational; AK2 (African Kontent 2) suits energetic, music-led spots where the voice-over carries the hype.`,
  },
  {
    slug: "turn-photos-clips-and-audio-into-ads",
    title: "Turn your photos, clips and audio into ads",
    excerpt: "Attach pictures, an MP4 clip or WAV audio in the Studio, and the right kind of generation is chosen for you.",
    category: "Guides",
    coverImageUrl: "/showcase/clips/tari-handover.jpg",
    seoTitle: "Make AI ads from your own photos, videos and audio",
    seoDescription: "Attach product photos, a video clip or a jingle in the Studio. Pictures become new images or the first frame, clips are edited, and audio guides the sound.",
    seoKeywords: ["AI ad from photo", "edit video with AI", "image to video Kenya", "product photo ads", "AI video editing"],
    body: `Your phone already holds the best raw material for an ad: real photos of your product, a clip of your shop, a jingle you paid for. The Studio's paperclip lets you use them.

## What you can attach

- **Pictures**: PNG, JPEG or WebP, up to 10 MB each
- **Clips**: MP4, up to 100 MB and 30 seconds
- **Audio**: WAV, up to 20 MB and 30 seconds

Up to ten files per message. Clips together and audio together can each add up to 30 seconds. Other formats (MOV, MP3) are refused before upload because the video models cannot read them. Export as MP4 or WAV first.

## The files choose the kind of generation

You do not need to know which model does what. Attach files, say what you want, and the quote tells you how they will be used:

- **A picture, with pictures attached**: *Image from your pictures*, a new picture that keeps the faces and products in yours.
- **A video, with a clip attached**: *Change your video*, your clip changed as you describe, at its own length.
- **A video, with one picture attached**: your picture becomes the *first frame* of the video.
- **A video, with several pictures or audio**: *Video from your references*, where the files guide the people, products and sound.

A short note on the quote explains the choice, for example "Your picture is the first frame." Switch the quote between Image and Video and the files are re-routed.

## Good examples

- Attach a clean product photo and ask for *"the same bottle on a market table at golden hour"*.
- Attach a 10-second clip of your salon and ask for *"warmer light and a calmer pace"*.
- Attach two photos of your mascot plus your jingle and ask for *"a 15-second launch spot"*.

## What happens to your files

Files stay with the project you attached them to, and only your team can open them. When you press Generate, the files the model needs are sent along with the request. Nothing is charged for uploading; the quote shows the credits before you generate.`,
  },
  {
    slug: "keep-your-character-consistent-with-ai-pictures",
    title: "Keep your mascot the same in every ad",
    excerpt: "Characters remember how a person or mascot looks. Make new pictures of them with AI, see the cost first, and use them across campaigns.",
    category: "Guides",
    coverImageUrl: "/showcase/clips/tari-mascot.jpg",
    seoTitle: "Consistent AI characters and mascots for your ads",
    seoDescription: "Create a character once, make new AI pictures of them after seeing the cost, and keep the same face and outfit in every ad.",
    seoKeywords: ["AI mascot", "consistent character AI", "brand character", "AI pictures", "ad character Kenya"],
    body: `A brand character, a mascot or a recurring "customer" builds recognition, but only if they look the same every time. AI models forget faces between requests. Characters fix that.

## Create the character once

Go to **Characters** and add a name and a description of how they look and act, for example *"Mama Wanjiru: a warm woman in her fifties, round glasses, a yellow headwrap, always laughing"*. Be specific: the description goes into every prompt that uses her.

Add up to six pictures. Front-on, well-lit photos work best.

## Make more pictures with AI

No photos yet, or need more poses? On the character's page press **Make pictures with AI**:

1. Describe the picture, for example *"smiling at her market stall, head and shoulders, soft daylight"*.
2. Choose how many (one to four), the shape, and the language of any words in the picture.
3. Leave **Keep this character's look** ticked if she already has pictures. They are sent to the model as references, so the same face comes back.
4. Press **See the cost**. You see the credits, your balance and the model. Nothing is charged yet.
5. Press **Accept and make**, or **Cancel**.

Finished pictures are added to the character automatically, and the AI director follows a recipe for reference pictures: one person, face fully visible, simple background, every described feature kept.

## Use the character everywhere

Pick the character in the Studio's bar and their name and description go into your prompt. Attach them to a campaign so the team knows who belongs where.

## Templates work the same way

Templates, the reusable looks your team starts from, also have **Make pictures with AI**. Use it to create the example images for a new template, again with the cost shown before anything is made.`,
  },
  {
    slug: "why-ai-ads-get-hands-and-text-wrong",
    title: "Why AI ads get hands and text wrong, and how we fix it",
    excerpt: "Six fingers and misspelled slogans make an ad look cheap. Here is what the Studio does on every request to avoid them.",
    category: "Product news",
    coverImageUrl: "/showcase/tari-poster.jpg",
    seoTitle: "Fixing AI hands and text in video and image ads",
    seoDescription: "How the Studio's prompt director, quality rules and model choice keep hands natural and on-screen words spelled correctly in AI ads.",
    seoKeywords: ["AI hands fingers", "AI text spelling", "AI ad quality", "Ideogram text", "AI poster text"],
    body: `Two mistakes give AI ads away at a glance: hands with the wrong number of fingers, and words that are almost, but not quite, spelled right. On a poster with your price and phone number, a single wrong letter can cost you the sale.

## Why it happens

Image and video models learn from pictures, not from rules. Hands appear in countless poses and are often half hidden, so models never learn "five fingers" as a fact. Letters are similar: the model learns what text looks like, not how to spell. The longer and more detailed the text, the more likely it drifts.

## What the Studio does on every request

**1. The prompt director asks for it explicitly.** Before your request reaches the model, the director rewrites it into a production prompt with fixed quality rules: every visible hand natural, with five fingers, doing a simple clear action (holding, pointing, tapping a phone); no close-ups of complicated finger poses.

**2. Only the words you asked for.** The director quotes on-screen words exactly as you gave them: large, bold, high-contrast lettering, fully inside the frame. No made-up words, no extra signs, no logos you did not provide. When there is nothing to write, it leaves space for you to add text later.

**3. A safety net without the director.** When the director is not available, every composed prompt still ends with the same ask for natural hands and exact, legible words. (If you choose *Use my exact words*, we send your words as written.)

**4. Negative prompts where the model takes them.** Models that accept a "what to avoid" field are told to avoid extra or fused fingers, distorted hands, garbled text and watermarks.

## Pick the right model for text

For posters and price cards, pick **Ideogram 4 (clear text)** on the quote. It is built for sharp, correctly spelled headlines, prices and contacts. For videos, keep on-screen text short: a headline, a price and a contact.

## Check before you generate

In scripts, press **Edit words** and read every on-screen line letter by letter. What you type there is what the model is asked to show.`,
  },
  {
    slug: "from-ad-to-sale-whatsapp-links-and-autopilot",
    title: "From ad to sale: tracked WhatsApp links, auto-replies and Autopilot",
    excerpt: "Making the ad is half the job. Here is how the Studio carries it through to the conversation that closes the sale.",
    category: "Guides",
    coverImageUrl: "/showcase/clips/tari-corridor.jpg",
    seoTitle: "Turn AI ads into WhatsApp sales in Kenya",
    seoDescription: "Publish to Facebook, Instagram and TikTok with a tracked WhatsApp link, answer messages automatically, and let Autopilot post your products every week.",
    seoKeywords: ["WhatsApp marketing Kenya", "tracked WhatsApp link", "auto reply WhatsApp", "social media scheduling", "Autopilot posts"],
    body: `In Kenya, most sales from a social ad end in a WhatsApp chat. The Studio is built around that path: make the ad, post it, answer the people who write, and see which ad brought the customer who paid.

## 1. Publish where your customers scroll

Connect your Facebook page, Instagram account and TikTok under **Social**, then schedule a finished image or video straight from the library. Pinterest is there too, for finding and saving looks to build templates from.

## 2. Add a tracked WhatsApp link

Every post can carry a tracked \`wa.me\` link with a reference code. When someone taps it, the chat opens with your number and the code, and the click is counted. Under **Leads** you see which post brought the person, so you know which ad to make more of.

## 3. Answer instantly

**Automations** reply to WhatsApp messages in seconds, from your own catalogue: product names, descriptions and the answers you approve. The **Inbox** keeps every conversation in one place for your team, with the lead and the ad it came from.

## 4. Let Autopilot keep you visible

Busy weeks are when posting stops. **Autopilot** makes a product post on a schedule you set, for example one product every Friday, and asks you before it goes out. You approve, reject or tweak; nothing is published without you.

## 5. Learn what works

Rate your results in the Studio with a thumbs up or down and a quick reason, and the Studio learns your brand: what to repeat, what to avoid. You can read and edit what it learned on the brand's page.

## Putting it together

A typical week:

1. Monday: type \`/script\` for a 15-second promo and make it with AK2 (African Kontent 2).
2. Tuesday: schedule it to Instagram and TikTok with a tracked WhatsApp link.
3. All week: automations answer the first questions; your team closes the sale in the inbox.
4. Friday: Autopilot proposes the weekly product post; you approve it from your phone.`,
  },
  {
    slug: "how-credits-work-in-the-studio",
    title: "How credits work: what an AI ad costs before you make it",
    excerpt: "One wallet pays for every image and video. The quote always shows the credits before anything is charged.",
    category: "Guides",
    coverImageUrl: "/showcase/showreel.jpg",
    seoTitle: "AI ad credits explained: images, videos and plans",
    seoDescription: "How Studio credits work for images and videos, why the price is shown before you generate, what is free, and how to top up by M-Pesa or card.",
    seoKeywords: ["AI ad cost Kenya", "AI video price", "credits explained", "M-Pesa top up", "AI image cost"],
    body: `Nobody likes a surprise bill. Everything in the Studio is paid from one credit wallet, and you always see the cost before you spend anything.

## The quote comes first

Describe what you want and the Studio answers with a quote: the kind of result, its length and shape, the model, and the credits it uses. Change the length, the model or the shape and the credits update. Nothing is charged until you press **Generate**.

The same is true elsewhere: **Make pictures with AI** on a character or template shows the credits and your balance, then waits for you to press **Accept and make**.

## How the cost is worked out

- **Images** cost a fixed number of credits each.
- **Videos** cost a number of credits per started block of seconds, so a longer clip costs more.
- Some models have their own rate. The quote always uses the rate of the model you picked.

Today's rates are on the [pricing page](/pricing), along with the shilling value of a credit at the pay-as-you-go rate.

## What is free

- Writing a script with \`/script\`
- The AI director rewriting your words into a production prompt before each generation
- Uploading pictures, clips and audio
- What the Studio learns about your brand from your feedback

## When a generation fails

If a generation fails or is blocked, its credits go straight back to your wallet, and the result card says so.

## Plans and top-ups

Plans add credits every month, and credits never expire, so unused credits stay in your wallet if a plan ends. Top up any time by M-Pesa (a prompt on your phone) or by card, M-Pesa or Apple Pay on Paystack's secure page. We never ask for your PIN or card number on our own pages.

## A tip for planning

Make one short version first. A 5-second test on the model you like costs a fraction of a 30-second final, and tells you whether the look is right before you commit.`,
  },
];

/** Every post the loader knows, launch posts first. */
export const BLOG_POSTS: SeedPost[] = [...LAUNCH_POSTS, ...STORY_POSTS, ...OCT_2026_POSTS];
