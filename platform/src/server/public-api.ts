import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { ASPECT_RATIOS } from "@/lib/generation-models";
import { LANGUAGES, studioChoicesSchema, type StudioChoices } from "@/lib/prompt-recipes";
import { AUDIENCES, CHRONOLOGY, ENDINGS, GENRES, NARRATION, STORY_FORMATS, storyInputSchema, STRUCTURES, TECHNIQUES } from "@/lib/narrative";
import { STORY_STYLES } from "@/lib/story-styles";
import { can, permissionsOf, type Permission, type Principal } from "@/lib/rbac";
import { orgIdOf } from "@/lib/tenant";

import { listModels, modelByKey } from "./ai-models";
import { createBrand, getBrandById, listBrands, updateBrand } from "./brands";
import { CAMPAIGN_SOURCES, createCampaign, listCampaigns } from "./campaigns";
import { listCharacters } from "./characters";
import { createTask, listTasks } from "./content";
import { wallet } from "./credits";
import { assetView, creditsFor } from "./generation";
import { createProduct, listProducts } from "./products";
import { listChannels, listPosts, schedulePosts } from "./social";
import { getPricing } from "./pricing-store";
import { requestFilm } from "./film";
import { chooseDirection, createStory, getStory, listStories, produceScene, rewriteScene } from "./stories";
import { createThread, generateFromQuote, listThreads, messageDetail, postMessage, threadDetail, updateQuote, type MessageView } from "./studio";
import { listForOrganization } from "./templates";
import { listContacts } from "./whatsapp";

/**
 * The public API, declared once.
 *
 * Every operation here is served three ways from this single table:
 *
 *   - REST, at /api/v1/<path>  (src/app/api/v1/**, one thin file per route)
 *   - MCP tools, at /api/mcp    (src/server/mcp.ts) for AI assistants
 *   - the OpenAPI document      (src/lib/openapi.ts) at /api/v1/openapi.json
 *
 * Each operation names the permission it needs. The caller is a Principal made
 * from an API key (or a console session), so a tool, a route and a screen are
 * all held to the same rule, and the organisation always comes from the key,
 * never from the request. Inputs are validated with zod on every path.
 */

export interface OpContext {
  principal: Principal;
  organizationId: string;
  request?: Request;
}

export interface Operation<S extends z.ZodObject<z.ZodRawShape> = z.ZodObject<z.ZodRawShape>> {
  /** Stable id, also the MCP tool name: snake_case, verb first */
  name: string;
  method: "GET" | "POST" | "PATCH";
  /** Relative to /api/v1; {param} segments must appear in the input schema */
  path: string;
  summary: string;
  /** What an AI assistant is told about the tool; also the OpenAPI description */
  description: string;
  permission: Permission;
  input: S;
  /** True when the operation changes nothing (MCP readOnlyHint; GET in REST) */
  readOnly: boolean;
  run: (ctx: OpContext, input: z.output<S>) => Promise<unknown>;
}

// ── shared pieces ─────────────────────────────────────────────────────────

const id = z.string().trim().min(1).max(64);
/** Query strings arrive as text; JSON (MCP) arrives typed. Both are accepted. */
const boolish = z.preprocess((v) => (v === "true" || v === "1" ? true : v === "false" || v === "0" || v === "" ? false : v), z.boolean()).optional();
const text = (max: number) => z.string().trim().max(max);
const isoDate = z.string().datetime({ message: "Use an ISO 8601 time, for example 2026-11-20T09:00:00Z." });

function op<S extends z.ZodObject<z.ZodRawShape>>(o: Operation<S>): Operation<S> {
  return o;
}

const guidelineText = (k: string, g: unknown): string | null => {
  const v = (g as Record<string, unknown> | null)?.[k];
  return typeof v === "string" && v.trim() ? v : null;
};

// ── me ────────────────────────────────────────────────────────────────────

const whoAmI = op({
  name: "who_am_i",
  method: "GET",
  path: "/me",
  summary: "Who this key acts as",
  description: "The person and team this API key acts as, their role, what the key may do, and the team's credit balance. Call this first.",
  permission: "org:read",
  input: z.object({}),
  readOnly: true,
  async run({ principal, organizationId }) {
    const [user, org, credits] = await Promise.all([
      db.user.findUnique({ where: { id: principal.userId }, select: { id: true, name: true, email: true } }),
      db.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, slug: true, plan: true, timezone: true } }),
      can(principal, "ai:generate") ? wallet(organizationId) : null,
    ]);
    const permissions = permissionsOf(principal.role).concat(principal.extraPermissions).filter((p) => can(principal, p));
    return {
      user,
      team: org,
      role: principal.role,
      via: principal.via ?? "session",
      scope: principal.allowedPermissions ? "READ" : "FULL",
      permissions: Array.from(new Set(permissions)).sort(),
      credits: credits ? { balance: credits.credits, unmetered: credits.unmetered } : null,
    };
  },
});

// ── brands ────────────────────────────────────────────────────────────────

const brandFields = {
  slogan: text(160).optional(),
  website: z.string().trim().url().max(500).optional(),
  voice: text(1000).optional().describe("Tone of voice, in a few lines"),
  audience: text(1000).optional().describe("Who the brand sells to"),
  look: text(1000).optional().describe("Visual style the ads should have"),
  colors: text(300).optional().describe("Brand colours, as names or hex codes"),
  dos: text(1000).optional().describe("What every ad must do"),
  donts: text(1000).optional().describe("What no ad may do"),
};

const listBrandsOp = op({
  name: "list_brands",
  method: "GET",
  path: "/brands",
  summary: "List brands",
  description: "The team's brands with their slogan, voice and audience notes. Brands carry the guidelines the Studio reads before every generation.",
  permission: "brand:read",
  input: z.object({ includeArchived: boolish }),
  readOnly: true,
  async run({ principal, organizationId }, input) {
    const rows = await listBrands(principal, input.includeArchived ?? false);
    const details = await db.brand.findMany({ where: { organizationId, id: { in: rows.map((r) => r.id) } }, select: { id: true, guidelines: true, website: true } });
    const byId = new Map(details.map((d) => [d.id, d]));
    return {
      brands: rows.map((b) => {
        const d = byId.get(b.id);
        return {
          id: b.id,
          brandNumber: b.brandNumber,
          name: b.name,
          slogan: b.slogan,
          website: d?.website ?? null,
          status: b.status,
          voice: guidelineText("voice", d?.guidelines),
          audience: guidelineText("audience", d?.guidelines),
          counts: { products: b._count.catalogueItems, tasks: b._count.tasks, posts: b._count.posts, channels: b._count.channels },
        };
      }),
    };
  },
});

const getBrandOp = op({
  name: "get_brand",
  method: "GET",
  path: "/brands/{id}",
  summary: "Get a brand",
  description: "One brand in full: guidelines (voice, audience, look, colours, always/never), contact, active products and connected channels.",
  permission: "brand:read",
  input: z.object({ id }),
  readOnly: true,
  async run({ principal }, input) {
    const b = await getBrandById(principal, input.id);
    return {
      brand: {
        id: b.id,
        brandNumber: b.brandNumber,
        name: b.name,
        slogan: b.slogan,
        website: b.website,
        status: b.status,
        timezone: b.timezone,
        defaultCurrency: b.defaultCurrency,
        guidelines: b.guidelines ?? {},
        contact: { name: b.contactName, email: b.contactEmail, phone: b.contactPhone },
        products: b.catalogueItems.map((p) => ({ id: p.id, name: p.name, priceCents: p.priceCents, description: p.description })),
        channels: b.channels.map((c) => ({ id: c.id, platform: c.platform, name: c.name, handle: c.handle, status: c.status })),
        createdAt: b.createdAt.toISOString(),
      },
    };
  },
});

const createBrandOp = op({
  name: "create_brand",
  method: "POST",
  path: "/brands",
  summary: "Create a brand",
  description: "Adds a brand with its guidelines. Fill in only what you know; the person can complete the rest in the console.",
  permission: "brand:write",
  input: z.object({ name: text(200).min(2), ...brandFields }),
  readOnly: false,
  async run({ principal, organizationId, request }, input) {
    const { name, slogan, website, ...g } = input;
    const guidelines = Object.fromEntries(Object.entries(g).filter(([, v]) => v));
    const brand = await createBrand({ organizationId, name, slogan, website, guidelines: Object.keys(guidelines).length ? guidelines : undefined, createdById: principal.userId, request });
    return { brand: { id: brand.id, brandNumber: brand.brandNumber, name, consoleUrl: `/app/brands/${brand.id}` } };
  },
});

const updateBrandOp = op({
  name: "update_brand",
  method: "PATCH",
  path: "/brands/{id}",
  summary: "Update a brand",
  description: "Changes a brand's name, slogan, website or guideline fields. Only the fields sent change.",
  permission: "brand:write",
  input: z.object({ id, name: text(200).min(2).optional(), ...brandFields }),
  readOnly: false,
  async run({ principal }, input) {
    const { id: brandId, name, slogan, website, ...g } = input;
    const existing = await getBrandById(principal, brandId);
    const guidelines = { ...((existing.guidelines ?? {}) as Record<string, unknown>) };
    let touched = false;
    for (const [k, v] of Object.entries(g)) {
      if (v !== undefined) {
        guidelines[k] = v;
        touched = true;
      }
    }
    const b = await updateBrand(principal, brandId, {
      ...(name !== undefined ? { name } : {}),
      ...(slogan !== undefined ? { slogan } : {}),
      ...(website !== undefined ? { website } : {}),
      ...(touched ? { guidelines } : {}),
    });
    return { brand: { id: b.id, name: b.name, slogan: b.slogan, website: b.website, guidelines: b.guidelines ?? {} } };
  },
});

// ── products, characters, templates ───────────────────────────────────────

const listProductsOp = op({
  name: "list_products",
  method: "GET",
  path: "/products",
  summary: "List products",
  description: "Products and services in the team's catalogue, with prices in cents (KES). Filter by brand or search by name.",
  permission: "product:read",
  input: z.object({ brandId: id.optional(), q: text(80).optional(), includeArchived: boolish }),
  readOnly: true,
  async run({ organizationId }, input) {
    const items = await listProducts(organizationId, { brandId: input.brandId, q: input.q || undefined, includeArchived: input.includeArchived ?? false });
    return { products: items };
  },
});

const createProductOp = op({
  name: "create_product",
  method: "POST",
  path: "/products",
  summary: "Create a product",
  description: "Adds a product to a brand's catalogue. Price is in cents of KES (750 shillings = 75000). Pictures are added in the console.",
  permission: "product:write",
  input: z.object({
    brandId: id,
    name: text(200).min(1),
    description: text(2000).optional(),
    priceCents: z.coerce.number().int().min(0).max(100_000_000_00).optional(),
    category: text(80).optional(),
    sku: text(80).optional(),
    url: z.string().trim().url().max(500).optional(),
    tags: z.array(text(40)).max(20).optional(),
  }),
  readOnly: false,
  async run({ principal, request }, input) {
    const p = await createProduct(principal, { ...input, priceCents: input.priceCents ?? null }, request);
    return { product: p };
  },
});

const listCharactersOp = op({
  name: "list_characters",
  method: "GET",
  path: "/characters",
  summary: "List characters",
  description: "Recurring people or mascots the team keeps, with descriptions, for use in Studio prompts (up to three per generation).",
  permission: "character:read",
  input: z.object({ brandId: id.optional() }),
  readOnly: true,
  async run({ organizationId }, input) {
    return { characters: await listCharacters(organizationId, { brandId: input.brandId }) };
  },
});

const listTemplatesOp = op({
  name: "list_templates",
  method: "GET",
  path: "/templates",
  summary: "List templates",
  description: "Templates the team may use in the Studio: the platform's, its own and other teams' public ones. A template's text goes in front of the prompt.",
  permission: "template:read",
  input: z.object({ usable: boolish }),
  readOnly: true,
  async run({ organizationId }, input) {
    return { templates: await listForOrganization(organizationId, { usable: input.usable ?? true }) };
  },
});

// ── campaigns and leads ───────────────────────────────────────────────────

const listCampaignsOp = op({
  name: "list_campaigns",
  method: "GET",
  path: "/campaigns",
  summary: "List campaigns",
  description: "Marketing campaigns with status, dates and budget. Studio generations and posts can be tied to a campaign.",
  permission: "campaign:read",
  input: z.object({ brandId: id.optional(), status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"]).optional() }),
  readOnly: true,
  async run({ principal }, input) {
    return { campaigns: await listCampaigns(principal, { brandId: input.brandId, status: input.status }) };
  },
});

const createCampaignOp = op({
  name: "create_campaign",
  method: "POST",
  path: "/campaigns",
  summary: "Create a campaign",
  description: "Starts a campaign for a brand. Source is where its traffic comes from. Budget is in cents of KES.",
  permission: "campaign:write",
  input: z.object({
    brandId: id,
    name: text(300).min(2),
    description: text(2000).optional(),
    source: z.enum(CAMPAIGN_SOURCES),
    budgetCents: z.coerce.number().int().min(0).optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    landingUrl: z.string().trim().url().max(2000).optional(),
  }),
  readOnly: false,
  async run({ principal, request }, input) {
    const c = await createCampaign(
      principal,
      { ...input, startDate: input.startDate ? new Date(input.startDate) : undefined, endDate: input.endDate ? new Date(input.endDate) : undefined },
      request,
    );
    return { campaign: c };
  },
});

const listLeadsOp = op({
  name: "list_leads",
  method: "GET",
  path: "/leads",
  summary: "List leads",
  description: "Contacts in the sales pipeline (mostly from WhatsApp), with stage, tags, notes and the campaign that brought them.",
  permission: "lead:read",
  input: z.object({ stage: z.enum(["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"]).optional(), q: text(80).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }),
  readOnly: true,
  async run({ principal }, input) {
    const rows = await listContacts(principal, { stage: input.stage, q: input.q || undefined }, { skip: 0, take: input.limit });
    return {
      leads: rows.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        stage: c.stage,
        source: c.source,
        tags: c.tags,
        notes: c.notes,
        brand: c.brand?.name ?? null,
        campaign: c.campaign ? { id: c.campaign.id, name: c.campaign.name } : null,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  },
});

// ── social ────────────────────────────────────────────────────────────────

const listChannelsOp = op({
  name: "list_channels",
  method: "GET",
  path: "/channels",
  summary: "List connected social accounts",
  description: "Facebook Pages, Instagram accounts, WhatsApp numbers and TikTok accounts connected to the team's brands, with their status. Posts are scheduled to channel ids.",
  permission: "channel:read",
  input: z.object({ brandId: id.optional() }),
  readOnly: true,
  async run({ principal }, input) {
    return { channels: await listChannels(principal, input.brandId) };
  },
});

const listPostsOp = op({
  name: "list_posts",
  method: "GET",
  path: "/posts",
  summary: "List social posts",
  description: "Scheduled, published and failed social posts, newest first, with the channel and campaign.",
  permission: "post:read",
  input: z.object({ status: text(30).optional(), channelId: id.optional(), campaignId: id.optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }),
  readOnly: true,
  async run({ principal }, input) {
    const rows = await listPosts(principal, { status: input.status, channelId: input.channelId, campaignId: input.campaignId }, { skip: 0, take: input.limit });
    return {
      posts: rows.map((p) => ({
        id: p.id,
        status: p.status,
        content: p.content,
        channel: { id: p.channelId, name: p.channel.name, platform: p.channel.platform },
        brand: p.brand.name,
        campaign: p.campaign ? { id: p.campaign.id, name: p.campaign.name } : null,
        scheduledAt: p.scheduledAt?.toISOString() ?? null,
        publishedAt: p.publishedAt?.toISOString() ?? null,
        externalUrl: p.externalUrl,
        error: p.error,
      })),
    };
  },
});

const schedulePostOp = op({
  name: "schedule_post",
  method: "POST",
  path: "/posts",
  summary: "Schedule a social post",
  description: "Schedules the same post to one or more channels, now or at a time. Attach a finished Studio asset by id. TikTok channels need the tiktok options TikTok requires (privacy level etc.), chosen by the person.",
  permission: "post:schedule",
  input: z.object({
    channelIds: z.array(id).min(1).max(10),
    text: text(2200).default(""),
    assetId: id.optional().describe("A READY asset from list_assets"),
    link: z.string().trim().url().max(2000).optional(),
    campaignId: id.optional(),
    scheduledAt: isoDate.optional().describe("Omit to publish now"),
    tiktok: z.record(z.unknown()).optional(),
  }),
  readOnly: false,
  async run({ principal, request }, input) {
    const posts = await schedulePosts(principal, { ...input, scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null }, request);
    return { posts };
  },
});

// ── content tasks ─────────────────────────────────────────────────────────

const listTasksOp = op({
  name: "list_tasks",
  method: "GET",
  path: "/tasks",
  summary: "List content tasks",
  description: "The content task board: briefs and deliverables with status, priority, assignee and due date.",
  permission: "content:read",
  input: z.object({ brandId: id.optional(), status: text(30).optional() }),
  readOnly: true,
  async run({ principal }, input) {
    const rows = await listTasks(principal, { brandId: input.brandId, status: input.status });
    return {
      tasks: rows.map((t) => ({
        id: t.id,
        taskNumber: t.taskNumber,
        title: t.title,
        description: t.description,
        contentType: t.contentType,
        status: t.status,
        priority: t.priority,
        brand: t.brand.name,
        assignee: t.assignee ? { name: t.assignee.name, email: t.assignee.email } : null,
        dueAt: t.dueAt?.toISOString() ?? null,
        targetPlatform: t.targetPlatform,
        counts: t._count,
        createdAt: t.createdAt.toISOString(),
      })),
    };
  },
});

const createTaskOp = op({
  name: "create_task",
  method: "POST",
  path: "/tasks",
  summary: "Create a content task",
  description: "Adds a task (a brief, a design, a video to make) to a brand's board for the team to work on.",
  permission: "task:write",
  input: z.object({
    brandId: id,
    title: text(300).min(2),
    description: text(3000).optional(),
    contentType: z.enum(["IDEA", "BRIEF", "DESIGN", "COPY", "VIDEO", "OTHER"]).default("BRIEF"),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
    dueAt: isoDate.optional(),
    targetPlatform: text(100).optional(),
  }),
  readOnly: false,
  async run({ principal, organizationId, request }, input) {
    const task = await createTask({ ...input, dueAt: input.dueAt ? new Date(input.dueAt) : undefined, organizationId, createdById: principal.userId, request });
    return { task };
  },
});

// ── assets and credits ────────────────────────────────────────────────────

const assetOut = (a: ReturnType<typeof assetView>) => ({
  ...a,
  /** Absolute download link once READY (needs the same Authorization header) */
  downloadPath: a.fileUrl,
});

const listAssetsOp = op({
  name: "list_assets",
  method: "GET",
  path: "/assets",
  summary: "List generated images and videos",
  description: "The library of generated media, newest first: status (GENERATING, READY, FAILED), prompt, model, length, shape and a download path for READY ones.",
  permission: "ai:generate",
  input: z.object({
    mediaType: z.enum(["IMAGE", "VIDEO"]).optional(),
    status: z.enum(["GENERATING", "READY", "FAILED"]).optional(),
    projectId: id.optional().describe("Only assets made in this Studio project"),
    q: text(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(24),
  }),
  readOnly: true,
  async run({ organizationId }, input) {
    const rows = await db.generatedAsset.findMany({
      where: {
        organizationId,
        archivedAt: null,
        ...(input.mediaType ? { mediaType: input.mediaType } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.projectId ? { threadId: input.projectId } : {}),
        ...(input.q ? { prompt: { contains: input.q, mode: "insensitive" as const } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: input.limit,
    });
    return { assets: rows.map((r) => assetOut(assetView(r))) };
  },
});

const getAssetOp = op({
  name: "get_asset",
  method: "GET",
  path: "/assets/{id}",
  summary: "Get a generated asset",
  description: "One generated image or video with its status, the prompt that was sent, the script (videos) and the download path when READY. Poll this while a generation runs.",
  permission: "ai:generate",
  input: z.object({ id }),
  readOnly: true,
  async run({ organizationId }, input) {
    const a = await db.generatedAsset.findFirst({ where: { id: input.id, organizationId } });
    if (!a) throw new ApiError(404, "NOT_FOUND", "Asset not found.");
    return { asset: assetOut(assetView(a)) };
  },
});

const getCreditsOp = op({
  name: "get_credits",
  method: "GET",
  path: "/credits",
  summary: "Credit balance",
  description: "The team's credit balance. Generations spend credits; a quote shows the cost before anything is spent.",
  permission: "ai:generate",
  input: z.object({}),
  readOnly: true,
  async run({ organizationId }) {
    const w = await wallet(organizationId);
    return { credits: w.credits, unmetered: w.unmetered };
  },
});

const listModelsOp = op({
  name: "list_models",
  method: "GET",
  path: "/models",
  summary: "List image and video models",
  description: "The models a quote can run on, with the kind of media each makes and which is the default. Pass a key as modelKey when updating a quote.",
  permission: "ai:generate",
  input: z.object({}),
  readOnly: true,
  async run() {
    const models = await listModels({ enabledOnly: true });
    return {
      models: models.map((m) => ({ key: m.key, label: m.label, media: m.media, modes: Object.keys(m.endpoints), defaultFor: m.defaultFor, description: m.description ?? null })),
    };
  },
});

// ── the Studio ────────────────────────────────────────────────────────────

/** Look-and-feel choices a quote takes, as the Studio's panel offers them (src/lib/prompt-recipes.ts). */
const choicesInput = studioChoicesSchema
  .extend({
    story: studioChoicesSchema.shape.story.describe("How the story is told; a key from list_story_styles. Omit to let the director pick one that fits."),
    camera: studioChoicesSchema.shape.camera.describe("Video only"),
    language: studioChoicesSchema.shape.language.describe("Language of speech and on-screen words"),
    avoid: studioChoicesSchema.shape.avoid.describe("Things to leave out, in plain words"),
    exact: studioChoicesSchema.shape.exact.describe("Send the words exactly, skipping the AI director"),
  })
  .strict();

const listStoryStylesOp = op({
  name: "list_story_styles",
  method: "GET",
  path: "/story-styles",
  summary: "List storytelling styles",
  description: "The ways the AI director can tell an ad's story: African storytelling, cinema, reality and documentary, and advertising classics. Pass a key as choices.story on update_quote or as story on describe_ad; with none the director picks one that fits and varies it.",
  permission: "ai:generate",
  input: z.object({ media: z.enum(["IMAGE", "VIDEO"]).optional() }),
  readOnly: true,
  async run(_ctx, input) {
    return {
      styles: STORY_STYLES.filter((x) => !input.media || x.media.includes(input.media)).map((x) => ({ key: x.key, label: x.label, group: x.group, summary: x.summary, inspiredBy: x.inspiredBy, media: x.media })),
    };
  },
});

/** What a quote will cost, worked out the same way the Studio's quote card does. */
async function quoteCredits(m: MessageView | null | undefined): Promise<number | null> {
  if (!m || m.kind !== "QUOTE" || !m.meta) return null;
  const [pricing, model] = await Promise.all([getPricing(), modelByKey(m.meta.modelKey)]);
  return creditsFor(pricing, m.meta.mode, m.meta.seconds ?? undefined, model ?? undefined);
}

const listProjectsOp = op({
  name: "list_studio_projects",
  method: "GET",
  path: "/studio/projects",
  summary: "List Studio projects",
  description: "Studio projects (chat threads where ads are described, quoted and generated), newest first.",
  permission: "ai:generate",
  input: z.object({ q: text(100).optional(), archived: boolish }),
  readOnly: true,
  async run({ organizationId }, input) {
    return { projects: await listThreads(organizationId, { archived: input.archived ?? false, q: input.q || undefined }) };
  },
});

const createProjectOp = op({
  name: "create_studio_project",
  method: "POST",
  path: "/studio/projects",
  summary: "Create a Studio project",
  description: "Opens a new Studio project to describe an ad in. Then call describe_ad with the project id.",
  permission: "ai:generate",
  input: z.object({ title: text(120).optional() }),
  readOnly: false,
  async run({ principal, organizationId }, input) {
    const t = await createThread(organizationId, principal.userId, input.title);
    return { project: { id: t.id, title: t.title, consoleUrl: `/content?project=${t.id}` } };
  },
});

const getProjectOp = op({
  name: "get_studio_project",
  method: "GET",
  path: "/studio/projects/{id}",
  summary: "Get a Studio project",
  description: "A project with every message: your descriptions, the quotes (with their credits), and generations with their assets.",
  permission: "ai:generate",
  input: z.object({ id }),
  readOnly: true,
  async run({ principal, organizationId }, input) {
    return threadDetail(organizationId, input.id, principal.userId);
  },
});

const describeAdOp = op({
  name: "describe_ad",
  method: "POST",
  path: "/studio/projects/{id}/messages",
  summary: "Describe an ad and get a quote",
  description:
    "Sends a description to a Studio project and returns the reply: a QUOTE (mode, length, shape, model and credits) or a script. Nothing is generated or charged until generate_from_quote is called with the quote's message id. Start the text with /image for a still, /video for a clip (default), /script for a timed ad script (free), /animate or /extend to build on a finished result (pass parentAssetId). Say the length and shape in words, for example '15 seconds, vertical'. Give brandId so the brand's guidelines shape the prompt.",
  permission: "ai:generate",
  input: z.object({
    id: id.describe("The project id"),
    text: text(2000).min(1),
    brandId: id.optional(),
    productId: id.optional(),
    characterIds: z.array(id).max(3).optional(),
    templateId: id.optional(),
    campaignId: id.optional(),
    parentAssetId: id.optional().describe("For /animate or /extend: the finished asset to build on"),
    story: studioChoicesSchema.shape.story.describe("A storytelling style key from list_story_styles; omit to let the director pick"),
    language: studioChoicesSchema.shape.language.describe("Language of speech and on-screen words"),
  }),
  readOnly: false,
  async run({ organizationId }, input) {
    const messages = await postMessage(organizationId, input.id, input.text, {
      parentAssetId: input.parentAssetId,
      context: { brandId: input.brandId ?? null, productId: input.productId ?? null, characterIds: input.characterIds ?? [], templateId: input.templateId ?? null, campaignId: input.campaignId ?? null },
    });
    let quote = messages.find((m) => m.kind === "QUOTE") ?? null;
    if (quote && (input.story || input.language)) {
      const choices: StudioChoices = { ...(input.story ? { story: input.story } : {}), ...(input.language ? { language: input.language } : {}) };
      quote = await updateQuote(organizationId, quote.id, { choices });
      const i = messages.findIndex((m) => m.id === quote!.id);
      if (i >= 0) messages[i] = quote;
    }
    return { messages, quoteId: quote?.id ?? null, credits: await quoteCredits(quote) };
  },
});

const updateQuoteOp = op({
  name: "update_quote",
  method: "PATCH",
  path: "/studio/quotes/{id}",
  summary: "Change a quote",
  description: "Changes a quote before generating: switch image/video, length in seconds (video, 4 to 30), shape, the model (a key from list_models), or the look-and-feel choices (story style, visual style, shot, camera, platform, language, things to avoid). Returns the new quote with its credits.",
  permission: "ai:generate",
  input: z.object({
    id: id.describe("The quote's message id"),
    mode: z.enum(["image", "video"]).optional(),
    seconds: z.coerce.number().int().min(2).max(30).optional(),
    aspectRatio: z.enum(ASPECT_RATIOS).optional(),
    modelKey: text(80).optional(),
    prompt: text(2000).optional(),
    choices: choicesInput.optional(),
  }),
  readOnly: false,
  async run({ organizationId }, input) {
    const { id: messageId, ...patch } = input;
    const message = await updateQuote(organizationId, messageId, patch);
    return { message, credits: await quoteCredits(message) };
  },
});

const generateOp = op({
  name: "generate_from_quote",
  method: "POST",
  path: "/studio/quotes/{id}/generate",
  summary: "Generate from a quote (spends credits)",
  description: "Spends the quoted credits and starts the generation. Calling it twice returns the same generation. Then poll get_studio_message (or get_asset) until the asset is READY or FAILED; images take under a minute, videos a few minutes.",
  permission: "ai:generate",
  input: z.object({ id: id.describe("The quote's message id") }),
  readOnly: false,
  async run({ principal, organizationId }, input) {
    const message = await generateFromQuote(organizationId, principal.userId, input.id, { mayProduceOrders: can(principal, "order:write") });
    return { message, assetId: message.asset?.id ?? null, status: message.asset?.status ?? null };
  },
});

const getMessageOp = op({
  name: "get_studio_message",
  method: "GET",
  path: "/studio/messages/{id}",
  summary: "Get a Studio message",
  description: "One message: a quote, or a generation with its asset's status (GENERATING, READY, FAILED) and download path.",
  permission: "ai:generate",
  input: z.object({ id }),
  readOnly: true,
  async run({ principal, organizationId }, input) {
    const message = await messageDetail(organizationId, input.id, principal.userId);
    return { message, assetId: message.asset?.id ?? null, status: message.asset?.status ?? null };
  },
});

// ── Story Studio ──────────────────────────────────────────────────────────

const listStoryOptionsOp = op({
  name: "list_story_options",
  method: "GET",
  path: "/stories/options",
  summary: "Story genres, structures, techniques and formats",
  description: "Everything create_story accepts: genres (combine up to three; the first leads), structures, storytelling techniques (up to four), formats with their length and scene counts, languages and the story controls.",
  permission: "ai:generate",
  input: z.object({}),
  readOnly: true,
  async run() {
    const pick = (list: ReadonlyArray<{ key: string; label: string; summary: string }>) => list.map((x) => ({ key: x.key, label: x.label, summary: x.summary }));
    return {
      genres: pick(GENRES),
      structures: STRUCTURES.map((x) => ({ key: x.key, label: x.label, summary: x.summary, beats: x.beats })),
      techniques: pick(TECHNIQUES),
      formats: STORY_FORMATS,
      languages: LANGUAGES.map((l) => ({ key: l.key, label: l.label })),
      controls: {
        dials: ["pacing", "emotion", "comedy", "suspense", "complexity", "dialogue"],
        dialRange: [1, 5],
        chronology: CHRONOLOGY,
        ending: ENDINGS,
        narration: NARRATION,
        audience: AUDIENCES,
        culture: "free text, for example Contemporary Kenya",
      },
    };
  },
});

const createStoryOp = op({
  name: "create_story",
  method: "POST",
  path: "/stories",
  summary: "Start a story from an idea",
  description:
    "Starts Story Studio on an idea. The writer proposes three to five story directions in the background (usually under a minute); poll get_story until status is CHOOSING, then call choose_story_direction. Uses the plan's AI writing allowance, never credits. See list_story_options for the keys.",
  permission: "ai:generate",
  input: storyInputSchema,
  readOnly: false,
  async run({ principal, request }, input) {
    const story = await createStory(principal, input, request);
    return { story: { id: story.id, title: story.title, status: story.status, consoleUrl: `/app/stories/${story.id}` } };
  },
});

const listStoriesOp = op({
  name: "list_stories",
  method: "GET",
  path: "/stories",
  summary: "List stories",
  description: "The team's stories with their status (DIRECTIONS, CHOOSING, DEVELOPING, READY, FAILED), format, genres and scene count, newest first.",
  permission: "ai:generate",
  input: z.object({ q: text(100).optional() }),
  readOnly: true,
  async run({ organizationId }, input) {
    return { stories: await listStories(organizationId, { q: input.q || undefined }) };
  },
});

const getStoryOp = op({
  name: "get_story",
  method: "GET",
  path: "/stories/{id}",
  summary: "Get a story",
  description:
    "One story: its directions while CHOOSING; once READY the storybook (premise, characters, setting, conflict, progression, climax, resolution, blueprint) and every scene (what we see, action, dialogue, narration, camera, lighting, sound, seconds, transition, emotion) with its production state, the exact credits of its quote, and the clip once made.",
  permission: "ai:generate",
  input: z.object({ id }),
  readOnly: true,
  async run({ principal }, input) {
    return { story: await getStory(principal, input.id) };
  },
});

const chooseDirectionOp = op({
  name: "choose_story_direction",
  method: "POST",
  path: "/stories/{id}/develop",
  summary: "Develop a story direction",
  description: "Picks one of a story's directions (index from get_story, starting at 0) and has the writer develop it into the full storybook in the background, usually in one to three minutes. Poll get_story until READY. An optional note steers the writer.",
  permission: "ai:generate",
  input: z.object({ id, index: z.coerce.number().int().min(0).max(9), note: text(1000).optional() }),
  readOnly: false,
  async run({ principal, request }, input) {
    const story = await chooseDirection(principal, input.id, { index: input.index, note: input.note ?? null }, request);
    return { story: { id: story.id, status: story.status } };
  },
});

const rewriteSceneOp = op({
  name: "rewrite_story_scene",
  method: "POST",
  path: "/stories/{id}/scenes/{sceneId}/rewrite",
  summary: "Rewrite one scene",
  description: "Has the writer rewrite one scene as asked (\"make it funnier\", \"add a twist where Otieno lies\"), keeping characters and continuity. Answers with the updated story. Uses the AI writing allowance.",
  permission: "ai:generate",
  input: z.object({ id, sceneId: id, change: text(1000).min(3) }),
  readOnly: false,
  async run({ principal }, input) {
    return { story: await rewriteScene(principal, input.id, input.sceneId, input.change) };
  },
});

const produceSceneOp = op({
  name: "produce_story_scene",
  method: "POST",
  path: "/stories/{id}/scenes/{sceneId}/produce",
  summary: "Make a scene into a priced quote",
  description:
    "Turns one READY scene into a quote in the story's Studio project; the clip follows the scene word for word. Nothing is charged. Read quote.credits from the returned scene, confirm with the person, then call generate_from_quote with quoteMessageId. Pass again=true for another take of a scene already made.",
  permission: "ai:generate",
  input: z.object({ id, sceneId: id, again: z.boolean().optional() }),
  readOnly: false,
  async run({ principal }, input) {
    const r = await produceScene(principal, input.id, input.sceneId, { again: input.again });
    const scene = r.story.scenes.find((s) => s.id === input.sceneId) ?? null;
    return { quoteMessageId: r.quoteMessageId, credits: scene?.quote?.credits ?? null, scene };
  },
});

const assembleFilmOp = op({
  name: "assemble_story_film",
  method: "POST",
  path: "/stories/{id}/film",
  summary: "Join a story's scene clips into one film",
  description:
    "Joins every scene that is in the film (each must have a finished clip; see get_story) into one MP4 with captions written from the script, in the background. Costs no credits. Poll get_story until film.status is READY; the film is a library asset (film.asset.id) you can download or post with schedule_post. burnCaptions=true also draws the captions onto the video.",
  permission: "ai:generate",
  input: z.object({ id, burnCaptions: z.boolean().optional() }),
  readOnly: false,
  async run({ principal, request }, input) {
    const film = await requestFilm(principal, input.id, { burnCaptions: input.burnCaptions }, request);
    return { film: { status: film.status, burnCaptions: film.burnCaptions ?? false } };
  },
});

// ── the table ─────────────────────────────────────────────────────────────

export const OPERATIONS: readonly Operation[] = [
  whoAmI,
  listBrandsOp,
  getBrandOp,
  createBrandOp,
  updateBrandOp,
  listProductsOp,
  createProductOp,
  listCharactersOp,
  listTemplatesOp,
  listCampaignsOp,
  createCampaignOp,
  listLeadsOp,
  listChannelsOp,
  listPostsOp,
  schedulePostOp,
  listTasksOp,
  createTaskOp,
  listAssetsOp,
  getAssetOp,
  getCreditsOp,
  listModelsOp,
  listStoryStylesOp,
  listProjectsOp,
  createProjectOp,
  getProjectOp,
  describeAdOp,
  updateQuoteOp,
  generateOp,
  getMessageOp,
  listStoryOptionsOp,
  createStoryOp,
  listStoriesOp,
  getStoryOp,
  chooseDirectionOp,
  rewriteSceneOp,
  produceSceneOp,
  assembleFilmOp,
] as unknown as readonly Operation[];

export const OPERATION_BY_NAME: ReadonlyMap<string, Operation> = new Map(OPERATIONS.map((o) => [o.name, o]));

export function operation(name: string): Operation {
  const o = OPERATION_BY_NAME.get(name);
  if (!o) throw new Error(`Unknown public API operation: ${name}`);
  return o;
}

/**
 * Runs one operation for a REST call: path params and the query (GET) or JSON
 * body (POST/PATCH) are merged into the operation's input and validated. The
 * route file itself has already checked the permission through handler().
 */
export async function runOperation(
  o: Operation,
  ctx: { principal: Principal; request: Request; params: Record<string, string>; searchParams: URLSearchParams },
): Promise<unknown> {
  let raw: Record<string, unknown> = {};
  if (o.method === "GET") {
    raw = Object.fromEntries(ctx.searchParams.entries());
  } else {
    const body = await ctx.request.text();
    if (body.trim()) {
      try {
        const parsed: unknown = JSON.parse(body);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
        raw = parsed as Record<string, unknown>;
      } catch {
        throw new ApiError(400, "BAD_REQUEST", "Send a JSON object in the request body.");
      }
    }
  }
  const input = o.input.parse({ ...raw, ...ctx.params });
  return o.run({ principal: ctx.principal, organizationId: orgIdOf(ctx.principal), request: ctx.request }, input);
}
