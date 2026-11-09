# Tari Studio as a creative operating system: audit, gaps and roadmap

Written 7 November 2026 against the master brief "Tari Studio: the complete AI storytelling, video production and distribution platform". It records what the codebase already does, what each module of the brief still needs, which parts depend on a third party granting access, and the order the work is done in. Update it at the end of every phase.

The target workflow is **idea → story → script → characters → storyboard → production → editing → distribution → audience → analytics → growth**. Every phase below extends an existing module; nothing is rebuilt beside it.

## 1. What exists today (audit)

| Area | What is there | Where |
|---|---|---|
| Accounts and teams | Sign-up, email codes, Google and TikTok sign-in, two-factor, teams (organisations), invites, seven roles with per-member grants, module licences, audit log | `src/lib/auth.ts`, `src/lib/rbac.ts`, `src/server/accounts.ts`, `teams.ts` |
| Brands | Brands with guidelines (voice, audience, look, colours, always/never), logo, cover, attachments, learned brand memory | `brands.ts`, `brand-profile.ts`, `brand-memory.ts` |
| Studio (production) | Chat projects; quote before charge; image, video, animate, extend, edit, reference modes; attachments; scripts (`/script`); the AI director with 25 storytelling styles; model catalogue managed by admins (Soul 2, Ideogram 4, Qwen, Seedance 2.5, AK1/AK2 on Wan, Kling, Hailuo); feedback | `studio.ts`, `generation.ts`, `prompt-director.ts`, `src/lib/prompt-recipes.ts`, `src/lib/story-styles.ts`, `ai-models.ts` |
| Characters and templates | Characters with reference pictures and AI pictures; private and public templates with recipe slots; Pinterest import | `characters.ts`, `templates.ts`, `pinterest.ts` |
| Library | Generated media with status, prompt sent, script, download | `/content/assets` |
| Publishing | Facebook Pages, Instagram (Graph), TikTok (Content Posting API, direct post), WhatsApp numbers; scheduled posts through the job queue; idempotent publish; TikTok status checks | `social.ts`, `meta.ts`, `tiktok-posting.ts` |
| Automation | Autopilot (scheduled generation, caption, post or approve first, credit caps, story-style rotation); WhatsApp and TikTok comment automations | `autopilot.ts`, `automations.ts` |
| Campaigns and leads | Campaigns, tracked links with click events, WhatsApp inbox, contacts as leads | `campaigns.ts`, `whatsapp.ts` |
| Content tasks | Brief-to-approval task board with submissions and comments | `content.ts` |
| Money | One credit wallet, plans, top-ups, M-Pesa (Daraja) and Paystack, renewals, refunds on failed generations, pricing set by admins | `credits.ts`, `subscriptions.ts`, `payments.ts`, `pricing-store.ts` |
| AI platform | Provider chain (Anthropic, NVIDIA), AI writing allowance per plan, usage and spend, assistant with tools and proposals | `ai.ts`, `assistant*.ts` |
| Developer surface | API keys, `/api/v1` REST API, MCP server, OpenAPI document | `public-api.ts`, `mcp.ts`, `openapi.ts` |
| Admin | Organisations, subscriptions, payments, pricing, AI and credits, queue limits, assistant settings, notifications, blog, marketing email, templates moderation | `/platform/*` |
| Infrastructure | Next.js 15 web plus a separate worker, Postgres with Prisma (82 models), Postgres job queue with retries and dedupe, encrypted credential vault, rate limits by identity | `src/worker`, `jobs.ts`, `secrets.ts` |

## 2. Gaps against the brief

Status: **Built** (works today), **Partial** (some of it works), **Missing**, **Needs access** (the code can be written, but a platform must approve the app or the account first).

| Brief module | Status | What is missing |
|---|---|---|
| A. Story Studio: story writer, narrative styles, structures, controls, directions | **Built in phase 2 (this release)** | Story universes, episode builder and story marketplace come later |
| A. Storybook experience | **Built in phase 2** as an illustrated, comic-panel storybook with a scene timeline | Generated cover and panel illustrations per scene; page-turn animation |
| A. Character creator | Partial | Characters exist; phase 2 adds "save this story character". Voice per character and consistency models are phase 3 |
| B. AI video and image generation | Built | Voice generation, music, lip-sync and upscaling models are missing from the model registry |
| B. Scene generator | **Built in phase 2**: each scene becomes a quote and a clip in a Studio project | Shot-level regeneration and camera variants |
| B. Video editor (timeline) | Partial (phase 3 started) | Film assembly is built: scenes in or out, trims, captions burned in or as .srt/.vtt, MP4 export into the Library. Still missing: transitions, text and logo overlays, music tracks, speed and colour |
| B. Audio studio, subtitles | Partial | Subtitles from the script are built; voice, music and audio mixing are not |
| C. Content hub, versions, collections | Partial | Library and projects exist; versions, folders, tags, licensing and distribution history per asset are missing |
| C. Approval workflows | Partial | Content tasks and Autopilot approvals exist; a general approval step for any asset is missing |
| D. Facebook, Instagram, TikTok publishing | Built | Reels-specific options, carousels, insights retrieval |
| D. YouTube, LinkedIn, Pinterest publishing, X | Missing, **needs access** | YouTube Data API (Google app verification for the upload scope), LinkedIn Posts API (Community Management access), Pinterest write scopes (Pinterest is connected today only for reading pins), X API (paid tier) |
| D. Connector framework and "My Connected Platforms" | Partial | Channels exist per platform; a common connector interface with declared capabilities, token health and one management page is phase 4 |
| D. Content calendar, publishing queue views | Partial | Scheduled posts exist; calendar views, drag-to-reschedule and bulk scheduling are phase 4 |
| E. Advertising Studio (Google, Meta, TikTok, LinkedIn ads) | Missing, **needs access** | Google Ads API developer token, Meta Marketing API (Ads Management standard access), TikTok for Business API, LinkedIn Marketing API. Phase 5 |
| F. Analytics, SEO, distribution planner | Partial | Campaign clicks and post metrics fields exist; platform insights sync, the planner and SEO packages are phase 6 |
| G. Creator marketplace | Partial | Public templates exist; paid listings, licences, earnings and payouts are phase 8 |
| H. Administration | Partial | Most admin sections exist; connector administration, moderation queue and marketplace approvals come with their phases |
| Repurposing engine (long video to clips) | Missing | Needs transcription, highlight detection and reframing; phase 6 |
| Automation builder (visual) | Partial | Autopilot and WhatsApp automations exist; a general trigger, condition and action builder is phase 7 |
| Agency, clients, brands hierarchy | Partial | Teams own brands; a client layer and client-reviewer role are phase 8 |

## 3. Third-party access needed (the owner's actions)

Nothing below can be honestly marked as working until the platform grants it. The connectors are built against official APIs and stay marked **Awaiting authorisation** in the product until then; no external operation is ever simulated in production.

| Platform | What to apply for | Used by |
|---|---|---|
| Google (YouTube) | OAuth consent screen verification for `youtube.upload` and `youtube.readonly`; YouTube Analytics API | YouTube publishing and channel analytics |
| Google Ads | Developer token (basic then standard access) | YouTube Demand Gen and Performance Max campaigns |
| Meta | App review for `pages_manage_posts`, `instagram_content_publish` (already used), plus Ads Management standard access | Reels, insights, Meta ads |
| TikTok | Content Posting API audit (posts are private until audited); TikTok for Business API | Public TikTok posts, TikTok ads |
| LinkedIn | Community Management API; Marketing Developer Platform | LinkedIn posts and ads |
| Pinterest | Write scopes `pins:write`, `boards:write` | Pinterest publishing |
| X | A paid API tier with media upload | X posts |
| Higgsfield (generation) | A balance that covers video, and the AK1 (Wan) endpoint on the key's plan | All video generation |

## 4. Phases

Each phase ends with the regression suite (typecheck, unit, integration, encoding, brand, permissions, links) green, a deploy with a database backup, and this document updated.

1. **Foundation** (this release): this audit and roadmap; the Narrative DNA library; the data model for stories and scenes; worker jobs for long AI work.
2. **Story intelligence** (this release): Story Studio with genres combined, structures, techniques and controls; several story directions before committing; the developed storybook with characters, setting, conflict, scene-by-scene breakdown (who, action, dialogue, what we see, camera, light, sound, length, transition, emotion), climax, resolution and a production blueprint; editing scenes; saving story characters; producing any scene as a priced quote in the Studio; the same through the API and MCP.
3. **Production studio**: *started 9 Nov 2026*: films assembled on the server with ffmpeg (scene selection, trims, captions burned in or as sidecar files, MP4 into the Library). Next: transitions, text and logo overlays, music and voice-over tracks, voice and music models in the registry, versions.
4. **Distribution studio**: the connector interface (`authorize`, `callback`, `refreshToken`, `revoke`, `getAccount`, `getCapabilities`, `publish`, `getPublishStatus`, `getAnalytics`, `validatePermissions`) wrapping today's Meta and TikTok code; "My Connected Platforms" with token health; YouTube, LinkedIn, Pinterest and X connectors behind their approvals; the multi-platform composer with per-platform packages; calendar and queue views.
5. **Advertising studio**: Google Ads (Demand Gen with YouTube assets), Meta, TikTok and LinkedIn ads, each behind an explicit spend confirmation; advertising spend never touches Tari credits.
6. **Growth intelligence**: insights sync per connector, a cross-platform dashboard that separates platform metrics from Tari estimates, the distribution planner, SEO packages, repurposing long videos into clips.
7. **Automation**: a visual workflow builder over the existing job queue (triggers, conditions, delays, retries, execution history), with publishing and spending only inside explicitly authorised rules.
8. **Commercialisation**: marketplace with licences, purchases from the credit wallet, creator earnings, moderation and likeness checks; agency client layer and client-reviewer role.
9. **Production readiness**: load and security review, connector sandbox tests, monitoring, documentation per module.

## 5. Story Studio design (phases 1 and 2)

- **Narrative DNA** (`src/lib/narrative.ts`): 21 genres that combine (up to three), 12 structures, 18 techniques (mystery escalation, nonlinear chronology, parallel timelines, delayed revelation, dramatic irony, foreshadowing and payoff, reversal, moral dilemma, situational and physical comedy, satire, survival, character-driven conflict, personal stakes inside a larger conflict, hero's journey, folktale frame, documentary witness, episodic cliffhanger, hook-to-payoff), and controls (pacing, emotional, comedy and suspense intensity, complexity, chronology, ending, dialogue density, narration, audience, cultural context). Each is written as craft the model can apply. Reference traditions (Christopher Nolan's time structures, James Cameron's personal stakes inside spectacle, everyday Kenyan sketch comedy in the spirit of creators such as Crazy Kennar, and small-incident-to-crisis escalation in recent Asian cinema) are named only as influences on technique; plots, scenes, dialogue and characters are never reproduced, and the instructions say so.
- **Flow**: a story is created from an idea (status `DIRECTIONS`), the worker writes three to five directions (`CHOOSING`), the person picks one and may add a note, the worker develops the storybook (`DEVELOPING`, then `READY`). Long AI calls run in the worker (`story.directions`, `story.develop`) so no request waits on them.
- **Data**: `Story` (idea, genres, structure, techniques, controls, format, language, directions, chosen direction, the book) and `StoryScene` (one row per scene, editable, linked to the Studio quote and the generated clip).
- **Production**: "Make this scene" turns the scene into a script message and a priced quote in the story's own Studio project; Generate spends credits through the existing wallet, refunds and queue. A scene is at most 30 seconds (the longest the video models make); joining scenes into one film is phase 3.
- **Costs**: writing stories uses the plan's AI writing allowance (metered as `story_directions` and `story_develop`); producing scenes costs the credits the quote shows.
