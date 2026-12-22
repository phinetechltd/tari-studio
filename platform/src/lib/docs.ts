import { PRODUCT_NAME } from "./brand";

/**
 * The user guide at /docs: one entry per guide, each a list of sections with a
 * Markdown body (the blog's subset: headings, lists, bold, links, code) and an
 * optional screenshot from public/docs/.
 *
 * Screenshots are taken from a local copy with the demo data by
 * `node scripts/docs-screenshots.mjs` (see the file for how). Retake them when
 * a screen changes; the file names below are what the script writes.
 */

export interface DocShot {
  src: string;
  alt: string;
  caption?: string;
}

export interface DocSection {
  heading: string;
  body: string;
  shot?: DocShot;
}

export interface DocGuide {
  slug: string;
  title: string;
  summary: string;
  group: "Start here" | "Make ads" | "Publish and sell" | "Your account" | "Platform admins";
  /** "admin": only signed-in platform admins see it (src/server/docs-access.ts); never listed publicly */
  audience?: "admin";
  sections: DocSection[];
}

const shot = (name: string, alt: string, caption?: string): DocShot => ({ src: `/docs/${name}.png`, alt, caption });
/** Screenshots of admin screens live outside public/ and are served only to platform admins. */
const adminShot = (name: string, alt: string, caption?: string): DocShot => ({ src: `/api/docs/shots/${name}.png`, alt, caption });

export const DOC_GROUPS: DocGuide["group"][] = ["Start here", "Make ads", "Publish and sell", "Your account", "Platform admins"];

export const DOC_GUIDES: DocGuide[] = [
  {
    slug: "getting-started",
    title: "Getting started",
    summary: "Create your account, add your brand and make your first ad.",
    group: "Start here",
    sections: [
      {
        heading: "Create an account",
        body: `Open **Create an account** from the home page. Enter your name, work email and a password, then confirm your email from the link we send.

Every account has a team (an organisation). You can invite colleagues later under **Team**, and belong to more than one team.`,
        shot: shot("signup", "The sign-up page"),
      },
      {
        heading: "Your home page",
        body: `After signing in you land on **Home**. From here you can:

- type an idea into the prompt bar and open it in the Studio
- see your credits, link clicks, new leads and unread conversations
- jump back into recent creations
- see anything that needs your attention, like a failed post

The menu on the left groups everything by **Create**, **Publish**, **Manage** and **Account**. On a phone, the tabs at the bottom go to Home, Create, Library and Inbox, and **More** opens the full menu.`,
        shot: shot("home", "The home dashboard with the prompt bar, credits and recent creations"),
      },
      {
        heading: "Add your brand first",
        body: `Open **Brands** and add your brand: name, slogan, colours, tone of voice, who you sell to, your visual style, and anything the ads must always or never do.

The Studio's AI director reads all of it before every generation, so a few good lines here make every ad more on-brand.`,
      },
      {
        heading: "Make your first ad",
        body: `Open the **Studio**, pick your brand in the bar above the chat, and describe the ad. You will see a quote with the credits before anything is made. Read [The Studio](/docs/studio) next.`,
      },
    ],
  },
  {
    slug: "install-app",
    title: "Get the phone app",
    summary: `Install ${PRODUCT_NAME} on your phone or computer, turn on notifications, and share photos straight to the Studio.`,
    group: "Start here",
    sections: [
      {
        heading: "Why install it",
        body: `${PRODUCT_NAME} installs straight from the website, with no app store. Once installed it:

- opens full screen from its own icon, with tabs at the bottom for Home, Create, Library and Inbox
- tells you when a video is ready, a payment lands or a customer request comes in, even with the app closed
- takes pictures, clips and voice files from your gallery with **Share**, straight into a new Studio project
- opens quickly on slow networks, because the app's own files stay on the phone

Your work is never stored on the phone: projects, results and messages stay on our servers, so you see the same thing on every device.`,
        shot: shot("phone-app", "The app on a phone: the home screen with the tab bar at the bottom"),
      },
      {
        heading: "Install on Android",
        body: `Open the website in Chrome, Samsung Internet or Edge and sign in. Then either:

- tap **Install** on the "Get the ${PRODUCT_NAME} app" card on Home, or
- tap **More** at the bottom, then **Install app** at the end of the menu, or
- open the browser menu (the three dots) and tap **Install app** or **Add to Home screen**.

The icon appears with your other apps. Open it from there from now on.`,
      },
      {
        heading: "Install on iPhone and iPad",
        body: `Open the website in Safari and sign in, then:

1. Tap **Share** (the square with an arrow pointing up).
2. Scroll down and tap **Add to Home Screen**, then **Add**.
3. Open ${PRODUCT_NAME} from its new icon.

Notifications on iPhone and iPad need iOS 16.4 or later, and work only in the app opened from the Home Screen, not in a Safari tab.`,
      },
      {
        heading: "Install on a computer",
        body: `In Chrome or Edge, click the install icon at the right of the address bar, or **Install app** at the bottom of the menu on the left. It opens in its own window and shows up with your other programs.`,
      },
      {
        heading: "Notifications on your phone",
        body: `Open **Profile**, then **Notifications on this phone**, and tap **Turn on notifications**. Allow them when the phone asks, then tap **Send a test** to see one arrive.

Every notification on the bell also comes to the phones you turned on: finished and failed generations, payments, new custom requests, reminders and alerts. Email and SMS are chosen separately, per event, just below.

The list under the button shows every phone and browser getting your notifications. Remove any you no longer use. Signing out turns notifications off on that phone, so a shared phone never shows the next person yours; turn them on again after you sign back in.`,
      },
      {
        heading: "Share photos and clips to the Studio",
        body: `On Android, with the app installed: open your gallery or WhatsApp, choose up to 10 pictures, clips or voice files, tap **Share**, and pick **${PRODUCT_NAME}**. The Studio opens a new project with the files attached and any shared text in the box, ready for you to describe what you want.

The Studio takes PNG, JPEG and WebP pictures up to 10 MB, MP4 clips up to 100 MB and 30 seconds, and WAV audio up to 20 MB and 30 seconds. See [Attach photos, clips and audio](/docs/attachments) for what each kind of file does.

iPhone does not offer installed web apps in the Share menu yet. There, attach files with the paperclip in the Studio.`,
      },
      {
        heading: "Shortcuts, updates and no connection",
        body: `Press and hold the app icon for shortcuts: **Create**, **Library**, **Inbox** and **Notifications**.

When we release a new version, the app shows **A new version of the app is ready**. Tap **Reload** when you are not in the middle of something.

With no connection the app says so and tries again by itself when you are back online. Nothing you already sent is lost, and generations keep running on our servers while you are offline.`,
      },
      {
        heading: "Removing the app",
        body: `Press and hold the icon and choose **Uninstall** (Android) or **Remove App** (iPhone). To stop notifications without removing it, use **Turn off on this phone** in Profile, or remove the phone from the list there from another device.`,
      },
    ],
  },
  {
    slug: "studio",
    title: "The Studio",
    summary: "Describe an ad, read the quote, generate, then improve or reuse the result.",
    group: "Make ads",
    sections: [
      {
        heading: "Describe what you want",
        body: `Type an idea in plain words, for example *"a tenant tops up a prepaid meter with M-Pesa, 10 seconds, vertical"*. Say how long and which shape if you know; otherwise the Studio picks sensible defaults.

Commands start with a slash. Type \`/\` to see them:

- \`/video\` a clip from a description (4 to 30 seconds)
- \`/image\` a still image
- \`/animate\` bring a finished image from this project to life
- \`/extend\` continue the last finished clip
- \`/script\` a timed ad script to read first (free)
- \`/quote\` captions, voice-over and music, priced on request

Use the bar above the chat to pick a **brand**, **product**, **characters**, **template** and **campaign**. A project remembers them, so you only pick once.`,
      },
      {
        heading: "Read the quote",
        body: `The Studio answers with a quote: what will be made, how long, which shape, which model, and the credits it uses. Nothing is charged yet.

On the quote you can:

- switch between **Video** and **Image**
- pick the **model**, for example *AK1 (African Kontent 1)*
- change the **length** and **shape**
- open **Look and feel** to choose a **story** (how it is told), a style, shot, camera move, platform, language and things to leave out
- tick **Use my exact words** to skip the AI director

Press **Generate** when you are happy. If you are short of credits, the button offers a top-up instead.`,
        shot: shot("studio-quote", "A Studio quote with the model, length, shape, look and feel, and credits"),
      },
      {
        heading: "Story styles",
        body: `Every ad is a short story, and the director knows many ways to tell one. Open **Look and feel** on a quote and pick a **Story**, or leave it and the director chooses one that fits your idea, your brand's tone and the length, and varies it from your project's earlier results so a feed never repeats itself.

The styles borrow the craft of well-known cinema directors, reality and documentary television, advertising classics and African storytelling, written as techniques (how the frame is built, how the story moves, how people talk) and localised for East Africa:

- **African storytelling**: Hadithi, the folktale with a proverb; Nairobi hustle; Afrobubblegum joyful colour; Nollywood drama; Ubuntu community heart.
- **Cinema**: symmetry and whimsy; epic tension with a ticking clock; street poetry spoken to camera; intimate realism; kinetic montage; magical realism; musical spectacle.
- **Reality and documentary**: nature documentary narration; food and travel host; pressure cooker; before and after; the pitch; day in the life; street interviews; customer story.
- **Advertising classics**: problem then solution; grit and glory; minimal reveal; comedy skit; offer countdown; living still.

Each result shows the style it was told in under **Prompt we sent**. Thumbs up or down on a result also teaches the Studio which stories work for your brand.`,
      },
      {
        heading: "The AI director",
        body: `Before your request reaches the model, the AI director rewrites it into a detailed production prompt using your brand, product, characters, template, choices and what the Studio has learned about your brand. It is free and takes up to a minute while the generation starts.

Open **Prompt we sent** on any result to see exactly what the model received, copy it, or start a new request from it.`,
      },
      {
        heading: "Results",
        body: `Videos take a few minutes and images under a minute. You can leave the page; the result appears when it is ready. Under each result:

- **Download** the file
- **Animate** an image, or **Extend** a clip
- **Improve** it: tap ideas or write what to change, and get a new quote
- **Another take** with the same settings
- **Make this automatic** to set up Autopilot from it
- rate it with a thumbs up or down and a reason, and **Keep** your favourites

If a generation fails, its credits go back to your wallet automatically.`,
        shot: shot("studio-result", "A finished result with download, improve, feedback and the prompt that was sent"),
      },
    ],
  },
  {
    slug: "story-studio",
    title: "Story Studio",
    summary: "Turn an idea into a story, read it as a storybook, then produce it scene by scene.",
    group: "Make ads",
    sections: [
      {
        heading: "From idea to storybook",
        body: `Open **Stories** in the menu and press **New story**. Describe your idea in a sentence or two, for example *"A young Kenyan entrepreneur discovers that her business partner is secretly sabotaging her company."*

Then choose the kind of story:

- **Genres**: up to three, and they combine; the first leads. *African comedy* with *mystery* and *social satire* is a real choice.
- **Structure**: three acts, five acts, hero's journey, a blockbuster beat sheet, mystery investigation, nonlinear, parallel, circular, episodic, anthology, hook to payoff, or documentary.
- **Techniques** (optional, up to four): small incident to big crisis, nonlinear chronology, delayed revelation, dramatic irony, foreshadowing, reversal, twist, multiple perspectives, moral dilemma, situational comedy and more.
- **Story controls**: pacing, emotional intensity, comedy, suspense, complexity and dialogue on a dial, plus chronology, ending, narration, audience and the cultural context.
- **Format**: an ad (15 to 30 seconds), a social short (30 to 90 seconds), a short film (2 to 4 minutes) or an episode (4 to 7 minutes).

Press **Propose story directions**. In about a minute the writer offers three to five different ways to tell the story, each with a logline, hook, turn, ending and why it works. Pick one, add a note if you like, and press **Develop this story**. One to three minutes later you have the storybook.`,
      },
      {
        heading: "Reading the storybook",
        body: `The storybook reads page by page: the cover, the premise and theme, the characters (what each wants, their flaw, how they look and sound), the world, the conflict and the beats, every scene, the climax and resolution, and the production blueprint.

Each scene is a panel: what the audience sees, the action, the dialogue in speech bubbles, the narration, the camera, lighting, sound, length, the emotion and the transition. The timeline at the top shows every scene at its length; click one to jump to it.

- **Edit** changes a scene's words directly.
- **Rewrite** asks the writer to change it ("make it funnier", "add a twist"); characters and continuity stay the same.
- **Save to characters** keeps a story character in your character library, so later ads and stories use the same person.
- **Choose another direction** develops a different direction instead.`,
      },
      {
        heading: "Producing the scenes",
        body: `Press **Make this scene** on a scene. It becomes a quote in the story's own Studio project, and the clip follows the scene word for word: what we see, who says what, the narration and the sound. The panel then shows the exact credits; press **Generate** to make the clip. Open the Studio project to change the model or length first.

Each scene is one clip of 4 to 30 seconds, the longest the video models make. The next section joins them into one film.

**Costs**: writing directions, storybooks and rewrites uses your plan's monthly AI writing allowance. Only making a scene into video spends credits, and you always see the price first. Failed clips are refunded.`,
      },
      {
        heading: "Putting the film together",
        body: `Page 8 of the storybook, **The film**, joins your scene clips into one video:

1. Tick the scenes that go in (all of them by default). Each needs a finished clip.
2. Trim a clip by cutting seconds from its start or end, for example to drop a slow first second.
3. Choose **Draw the captions onto the video** if you want the words on screen; captions are written from the script's dialogue and narration either way.
4. Press **Put the film together**. It usually takes under a minute and costs no credits.

The clips are joined in scene order, framed for the story's shape (vertical for ads and shorts, widescreen for films and episodes, with black bars rather than stretching), at 30 frames a second with the sound kept.

When it is ready you can watch it on the page, **Download MP4**, download the captions as **.srt** or **.vtt** for YouTube and other players, or post it: the film is in your **Library**, so it appears in the Social composer like any other video. Change a scene or a trim and press **Put the film together again** for a new cut; earlier cuts stay in the Library.`,
      },
      {
        heading: "Originality",
        body: `The writer learns technique from great storytelling, from the time play of nonlinear thrillers to everyday Kenyan sketch comedy, but every story it writes is original. It never copies the plots, scenes, dialogue or characters of real films, shows or creators, never uses real public figures, and never invents prices or claims about your brand.`,
      },
    ],
  },
  {
    slug: "african-kontent-models",
    title: "AK1 and AK2: African Kontent models",
    summary: "When to use AK1 or AK2, and how to set the language of speech and on-screen words.",
    group: "Make ads",
    sections: [
      {
        heading: "Two models, two styles",
        body: `**AK1 (African Kontent 1)** makes grounded, documentary-style video: real homes, shops and streets, natural daylight, candid people. Use it for true-story ads, testimonials and before-and-after scenes. 2 to 30 seconds, with sound.

**AK2 (African Kontent 2)** makes vivid Afro-cinematic commercials: bold colour, modern African fashion, music-led pacing. Use it for launches and scroll-stopping social spots. 2 to 30 seconds, with sound.

For both, the AI director adds African scenes, people, language and accents to your request.`,
      },
      {
        heading: "Pick the model on a quote",
        body: `On any video quote, open **Model** and choose *AK1 (African Kontent 1)* or *AK2 (African Kontent 2)*. The length adjusts to what the model makes, and the credits update. The quote names the model before you generate.`,
        shot: shot("studio-ak-model", "A video quote set to the AK1 model with the language set to Kiswahili and English"),
      },
      {
        heading: "Choose the language",
        body: `Open **Look and feel** on the quote and set **Language of speech and on-screen words**:

- English (Kenyan)
- Kiswahili
- Kiswahili and English (Kenyan mix)
- English (international)
- French
- Chinese (Mandarin)

Every spoken line, the voice-over and every word on screen follow it. Brand names, prices, phone numbers and web addresses stay exactly as you typed them. Left empty, the director uses English as Kenyans speak it, or the language you wrote your idea in.`,
      },
    ],
  },
  {
    slug: "scripts",
    title: "Scripts with /script",
    summary: "Have the AI director write a timed ad script, correct any word, then make the video.",
    group: "Make ads",
    sections: [
      {
        heading: "Ask for a script",
        body: `Type \`/script\`, the length and what the ad is about:

> /script 30 seconds: a landlord struggles with one shared meter, then sub-meters give every tenant their own units

Scripts are free and take about a minute. A **Writing the script** card shows while the director works; you can keep working in the meantime. The script uses the brand, product, characters and language you picked.`,
      },
      {
        heading: "Read and edit it",
        body: `The script arrives as timed scenes. Each scene shows what we see, who speaks and their line, any voice-over, the sound, and the **words on screen**.

Press **Edit words** to change any of it. Check on-screen words letter by letter: prices, phone numbers and web addresses must be exactly right. Press **Copy** to share the script with your team.`,
        shot: shot("studio-script", "A script card with timed scenes, dialogue, voice-over and on-screen words"),
      },
      {
        heading: "Make the video",
        body: `Press **Make this video**. You get a normal quote whose length follows the script; pick AK1 or AK2 and the language, check the credits, and press **Generate**. The director uses your approved script exactly as written.

When the video is ready, open **Script** under it to see what it was made from. A video you make without a script also gets one: the director writes it first and keeps it with the result.`,
      },
    ],
  },
  {
    slug: "attachments",
    title: "Attach photos, clips and audio",
    summary: "Use your own pictures, an MP4 clip or WAV audio; the Studio picks the right kind of generation.",
    group: "Make ads",
    sections: [
      {
        heading: "Attach files",
        body: `Press the **paperclip** in the Studio's message box and choose files:

- pictures: PNG, JPEG or WebP, up to 10 MB each
- clips: MP4, up to 100 MB and 30 seconds
- audio: WAV, up to 20 MB and 30 seconds

Up to 10 files per message; clips together and audio together can each add up to 30 seconds. Each file appears as a chip you can remove before sending. Other formats (MOV, MP3) are refused: export as MP4 or WAV first.`,
        shot: shot("studio-attachments", "The Studio message box with attached picture and audio chips"),
      },
      {
        heading: "How the files are used",
        body: `Send your message and the quote says how the files will be used:

- **a picture, with pictures attached**: *Image from your pictures*, keeping the faces and products in them
- **a video, with a clip attached**: *Change your video*, at the clip's own length
- **a video, with one picture**: the picture is the **first frame**
- **a video, with several pictures or audio**: *Video from your references*

Switch the quote between Image and Video and the files are re-routed. If the chosen model takes fewer files than you attached, the quote says which are used.`,
        shot: shot("studio-route", "A quote showing attached files and the note on how they will be used"),
      },
    ],
  },
  {
    slug: "brands-and-memory",
    title: "Brands and brand memory",
    summary: "Set up a brand once; the Studio learns what works from your feedback.",
    group: "Make ads",
    sections: [
      {
        heading: "Brand details",
        body: `Under **Brands**, each brand holds its name, slogan, colours, tone of voice, audience, visual style, and what ads must always and never do. A product brings its brand along when you pick it in the Studio.`,
      },
      {
        heading: "What the Studio has learned",
        body: `When you rate results with a thumbs up or down and a reason (for example *"off-brand colours"* or *"love the lighting"*), or press **Keep**, the Studio rewrites a few short notes about the brand a few minutes later. The AI director reads them on every request.

Open the brand's page to see **What the Studio has learned**. You can add your own notes, edit or delete any note, or **Forget all**. Your own notes are never changed by the Studio. Another team can never see your brand's notes.`,
        shot: shot("brand-memory", "A brand page with the notes the Studio has learned"),
      },
    ],
  },
  {
    slug: "characters-and-templates",
    title: "Characters, templates and AI pictures",
    summary: "Keep a person or a look consistent, and make their pictures with AI after seeing the cost.",
    group: "Make ads",
    sections: [
      {
        heading: "Characters",
        body: `Under **Characters**, add a person or mascot with a specific description of how they look and act, and up to six pictures. Pick them in the Studio and their description goes into the prompt.`,
      },
      {
        heading: "Create image",
        body: `On a character, a brand, or one of your templates, press **Create image**:

1. Describe the picture.
2. Choose how many (1 to 4), the shape, and the language of any words in it.
3. For a character with pictures, leave **Keep this character's look** ticked: the current pictures guide the new ones so the face stays the same. On a brand, **Use your logo and brand pictures as a guide** keeps its colours and style.
4. Press **See the cost**. You see the credits, your balance and the model.
5. Press **Accept and make**, or **Cancel**. Nothing is charged before you accept.

Finished pictures are added automatically: up to 6 per character, 24 per template, and to a brand's pictures (12 files per brand). Your plan may make one at a time; the cost box says so.`,
        shot: shot("character-ai-pictures", "Making a character's pictures with AI, with the cost shown before accepting"),
      },
      {
        heading: "Templates",
        body: `Templates are reusable looks your team starts from. A template's text can include slots like \`{{brand}}\`, \`{{product}}\` and \`{{idea}}\` that fill in from what you pick in the Studio. Keep a template private to your team or share it publicly once its pictures are yours to share.`,
      },
    ],
  },
  {
    slug: "publishing",
    title: "Publishing to social media",
    summary: "Connect Facebook, Instagram and TikTok, and schedule posts with tracked links.",
    group: "Publish and sell",
    sections: [
      {
        heading: "Connect your accounts",
        body: `Open **Social** and connect your Facebook page, Instagram business account and TikTok. Connections belong to your team; reconnect any time a platform asks you to.`,
        shot: shot("social", "The Social page with connected accounts"),
      },
      {
        heading: "Schedule a post",
        body: `Pick a finished image or video from the **Library**, write or generate the caption, choose the accounts and a time, and add a tracked WhatsApp link so you can see which post brought each lead. Posts that fail show up under **Needs attention** on your home page.`,
      },
    ],
  },
  {
    slug: "whatsapp-and-leads",
    title: "WhatsApp, inbox and leads",
    summary: "Answer every message quickly and see which ad brought the customer.",
    group: "Publish and sell",
    sections: [
      {
        heading: "Inbox",
        body: `The **Inbox** keeps every conversation in one place for the team, with the lead and the ad it came from.`,
        shot: shot("inbox", "The shared inbox"),
      },
      {
        heading: "Automations",
        body: `**Automations** answer WhatsApp messages in seconds from your catalogue and the answers you approve. Your team picks up the conversation in the inbox.`,
        shot: shot("automations", "Automation rules for WhatsApp replies"),
      },
      {
        heading: "Tracked links and leads",
        body: `Every tracked \`wa.me\` link carries a reference code. When someone taps it, the click is counted and the person appears under **Leads** with the post or campaign that brought them.`,
      },
    ],
  },
  {
    slug: "autopilot",
    title: "Autopilot",
    summary: "A product post on a schedule, approved by you before it goes out.",
    group: "Publish and sell",
    sections: [
      {
        heading: "Set it up",
        body: `Open **Autopilot** and choose a product, a schedule (for example every Friday), the accounts and the style. You can also start from a result you like: **Make this automatic** under any Studio result.

Each run makes the post and waits for you. Approve, reject or tweak it; nothing is published without you.`,
        shot: shot("autopilot", "The Autopilot page with scheduled product posts"),
      },
    ],
  },
  {
    slug: "assistant",
    title: "The AI assistant",
    summary: "Ask for help filling in brands, products and characters, or preparing prompts.",
    group: "Your account",
    sections: [
      {
        heading: "Chat with the assistant",
        body: `Open **Assistant** from the menu, or the floating button on any page. Ask it to fill in a brand from a photo of your shop sign, set up a product, create a character or prepare a prompt for the Studio. You can attach pictures to a message.

The assistant never saves anything on its own: when it wants to change something it shows a proposal, and you press **Apply** or dismiss it.`,
        shot: shot("assistant", "The assistant page with a chat and starter suggestions"),
      },
    ],
  },
  {
    slug: "privacy-and-your-data",
    title: "Privacy and your data",
    summary: "Who can see your team's work, what goes to AI providers, and how to delete data.",
    group: "Your account",
    sections: [
      {
        heading: "Your team's data stays with your team",
        body: `Projects, attachments, characters, templates, brands, leads and conversations belong to your team. Everything you open is checked against your team, and files are only served to its members. Roles decide who in the team may see or change what; see [Team](/app/team) for each person's role.`,
      },
      {
        heading: "What goes to AI providers",
        body: `When you generate, we send the request to an AI provider: your words or script, the brand, product and character details you picked, and the files you attached for that result. Open **Prompt we sent** on any result to see exactly what the model received. We do not use your content to train AI models of our own.`,
      },
      {
        heading: "Pictures of people",
        body: `Only upload or make pictures, clips and audio of people who agreed to appear in your ads, and of children only with a parent's or guardian's consent. Never imitate a real person without their permission.`,
      },
      {
        heading: "Deleting and your rights",
        body: `You can delete results in the library, attachments you have not sent, your templates, and what the Studio learned about a brand; projects and characters can be archived. To get a copy of your data, correct it, have something deleted for good or close your account, write to us from the email on your account. The full details, including your rights under the Kenya Data Protection Act, are in the [privacy policy](/privacy).`,
      },
    ],
  },
  {
    slug: "credits-and-billing",
    title: "Credits, plans and billing",
    summary: "One credit balance pays for everything; see the cost before you spend.",
    group: "Your account",
    sections: [
      {
        heading: "How credits work",
        body: `Images cost a fixed number of credits; videos cost credits per started block of seconds, at the rate of the model you pick. Every quote shows the credits first. Scripts, the AI director, uploads and brand memory are free. Failed generations are refunded automatically. See [Pricing](/pricing) for today's rates.`,
      },
      {
        heading: "Plans and top-ups",
        body: `Open **Plan & billing** to choose a plan (monthly credits) or top up. Pay by M-Pesa or card: as a prompt on your phone, or on Paystack's secure page, which offers M-Pesa, card and Apple Pay. If the phone prompt is not offered, choose Paystack and pick M-Pesa there. Credits never expire.`,
        shot: shot("billing", "The plan and billing page with the credit balance and top-up options"),
      },
    ],
  },
  {
    slug: "connect-ai-tools",
    title: "Connect AI tools and the API",
    summary: `Let Claude, Cursor or your own software use ${PRODUCT_NAME} for you, with an API key.`,
    group: "Your account",
    sections: [
      {
        heading: "What this is",
        body: `${PRODUCT_NAME} can be used by other software, not only by people in the console:

- **AI assistants** such as Claude Desktop, Claude Code, Cursor, Windsurf and ChatGPT connect to ${PRODUCT_NAME} as an **MCP server** (Model Context Protocol). They get tools to list your brands and products, describe an ad, read the quote, generate it, and schedule posts, and they do all of it as you.
- **Your own programs** (a website, a spreadsheet script, an automation tool like Zapier or n8n) call the **REST API** at \`/api/v1\` with the same key.

Both need an **API key**, which you make in the console under **Settings → API & AI access**. A key acts as you, inside the team you were working in when you made it, with your role. You can make a key that only reads.`,
      },
      {
        heading: "Make an API key",
        body: `1. Open [Settings → API & AI access](/settings/api-keys).
2. Under **Make a key**, name it after the tool that will use it ("Claude Desktop"), choose **Read and write** or **Read only**, and whether it should stop working after a while.
3. Press **Make the key** and copy it at once. It is shown **once**; we keep only a fingerprint, so if you lose it, make a new one.

A key looks like \`tsk_\` followed by 40 letters and numbers. Treat it like a password: paste it into the tool's settings, never into a chat, an email or a public place. If it leaks, press **Revoke** and anything using it stops at once. You can have up to 10 keys per team.`,
      },
      {
        heading: "Connect Claude Desktop",
        body: `1. In Claude Desktop open **Settings → Developer → Edit Config**. This opens \`claude_desktop_config.json\`.
2. Add this inside \`mcpServers\` (the page in the console shows it ready to copy with your key filled in):

\`\`\`
"tari-studio": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://taristudio.africa/api/mcp",
           "--header", "Authorization: Bearer tsk_YOUR_KEY"]
}
\`\`\`

3. Save and restart Claude. You should see the tools (a hammer icon) in a new chat. Ask: *"Which brands do I have in ${PRODUCT_NAME}?"*

Replace the address with the one you sign in at if it is different, and the key with your own. \`mcp-remote\` needs Node.js installed on your computer; Claude Desktop can also connect to remote servers directly in its **Connectors** settings, where you paste the same address and header.`,
      },
      {
        heading: "Connect Claude Code, Cursor and others",
        body: `**Claude Code** (the terminal tool): run once

\`\`\`
claude mcp add --transport http tari-studio https://taristudio.africa/api/mcp --header "Authorization: Bearer tsk_YOUR_KEY"
\`\`\`

**Cursor, Windsurf and other MCP clients**: add a remote MCP server with the URL \`https://taristudio.africa/api/mcp\` and the header \`Authorization: Bearer tsk_YOUR_KEY\`. Their settings file usually takes:

\`\`\`
"tari-studio": {
  "url": "https://taristudio.africa/api/mcp",
  "headers": { "Authorization": "Bearer tsk_YOUR_KEY" }
}
\`\`\`

**ChatGPT** connectors and other tools that want **OpenAPI** can read the API's description at \`/api/v1/openapi.json\` and authenticate with the same bearer key.`,
      },
      {
        heading: "What an assistant can do",
        body: `Once connected, speak to the assistant in plain words. It uses these tools, each held to your role:

- **Read**: \`who_am_i\`, \`list_brands\`, \`get_brand\`, \`list_products\`, \`list_characters\`, \`list_templates\`, \`list_campaigns\`, \`list_leads\`, \`list_channels\`, \`list_posts\`, \`list_tasks\`, \`list_assets\`, \`get_asset\`, \`get_credits\`, \`list_models\`.
- **Make ads**: \`create_studio_project\`, \`describe_ad\` (returns a quote with its credits; takes a \`story\` and \`language\`), \`list_story_styles\` (how a story can be told), \`update_quote\` (length, shape, image or video, model, and the look-and-feel \`choices\`), \`generate_from_quote\` (**spends credits**), \`get_studio_message\` to follow progress, \`get_studio_project\` to read a whole project.
- **Stories**: \`list_story_options\`, \`create_story\` (returns directions in the background), \`get_story\`, \`list_stories\`, \`choose_story_direction\` (develops the storybook), \`rewrite_story_scene\`, \`produce_story_scene\` (a priced quote you then generate), \`assemble_story_film\` (joins the clips into one film with captions, free).
- **Change things**: \`create_brand\`, \`update_brand\`, \`create_product\`, \`create_campaign\`, \`create_task\`, \`schedule_post\` (**publishes to your connected accounts**).
- **Help**: \`how_to_use\` returns this guide.

Try: *"Make a 15-second vertical video for my brand about the Friday offer, quote first."* The assistant lists your brands, opens a project, describes the ad with your brand's guidelines, and shows you the quote. Say yes and it generates, then tells you when the video is ready and where to download it.

**Never, with any key**: connecting social accounts, approving content, managing people, buying credits or changing settings. Those need a signed-in person with two-factor sign-in. A **read-only** key can also not create, change or generate anything.`,
      },
      {
        heading: "Use the REST API",
        body: `Send your key as a header on every request: \`Authorization: Bearer tsk_YOUR_KEY\`. Every answer is \`{"ok": true, "data": ...}\` or \`{"ok": false, "error": {"code": "...", "message": "..."}}\`.

\`\`\`
curl https://taristudio.africa/api/v1/me \
  -H "Authorization: Bearer tsk_YOUR_KEY"
\`\`\`

To make an image: create a project (\`POST /api/v1/studio/projects\`), describe it (\`POST /api/v1/studio/projects/{id}/messages\` with \`{"text": "/image a poster for ...", "brandId": "..."}\`), read the quote's credits in the answer, then \`POST /api/v1/studio/quotes/{quoteId}/generate\`. Poll \`GET /api/v1/studio/messages/{quoteId}\` until the asset's status is \`READY\`, then download it from the \`downloadPath\` with the same header.

The complete list of routes, fields and examples is in the [OpenAPI document](/api/v1/openapi.json). Each key may make 300 requests a minute; past that you get \`429\` with a \`Retry-After\` header.`,
      },
      {
        heading: "Safety and who sees what",
        body: `- A key does exactly what **you** could do in the console, no more. Remove a person from the team and their keys stop too.
- Everything done with a key is recorded in the **audit trail** under your name, so the team can see what an assistant did.
- Owners and others who manage the team can see and revoke every key in the team under **API & AI access**.
- Generation spends credits only at **Generate**; a quote costs nothing. Ask your assistant to confirm the credits with you before generating.
- Posting publishes to real accounts. Ask your assistant to show you the text, channels and time before it schedules.
- If anything looks wrong, revoke the key. Making a new one takes ten seconds.`,
      },
    ],
  },
  {
    slug: "admin-guide",
    title: "For platform admins",
    summary: "Run the blog, the AI models and prices, the task queue, and the platform's templates.",
    group: "Platform admins",
    audience: "admin",
    sections: [
      {
        heading: "The blog",
        body: `Only platform admins write the blog. Open **Platform admin → Blog** to write a post or draft one with AI, set its category and search details, and publish it to the public blog. Launch posts can be loaded as drafts on the server with \`npm run blog:seed\`.`,
        shot: adminShot("platform-blog", "Platform admin blog list with draft posts"),
      },
      {
        heading: "AI models and credits",
        body: `**Platform admin → AI & credits** lists every model (Soul 2, Seedance 2.5, AK1, AK2, Ideogram 4, Qwen Image 3, and more), their prices in credits and which is the default for each kind of generation. Record Higgsfield top-ups, set alerts and budgets, and enter text-AI prices for models without a list price.`,
        shot: adminShot("platform-ai", "Platform admin AI models and credits page"),
      },
      {
        heading: "Tasks & schedules",
        body: `**Platform admin → Tasks & schedules** shows what the worker is running now, what is waiting and when it runs, every generation by stage (waiting for a slot, starting, rendering), how full each model's slots are, the Autopilot schedule, and tasks that ran out of attempts (with a Retry button).

Set how many generations render at once across the platform and per model. Keep these at or below what your Higgsfield plan allows at once: a generation that finds its model full is not failed, it waits in the queue and starts when a slot frees up, and people see "In the queue". Each plan separately limits how many one organisation runs together. The worker runs several tasks at once (\`WORKER_CONCURRENCY\`, default 4) and always keeps one slot for quick tasks such as progress checks and notifications.`,
        shot: adminShot("platform-queue", "Platform admin Tasks and schedules page with generations by stage and model slots"),
      },
      {
        heading: "Templates",
        body: `**Platform admin → Templates** holds the platform's own templates, shared with every team, and lets you review and hide public templates from teams. Platform templates also have **Create image**, paid from your own organisation's credits.`,
      },
    ],
  },
];

