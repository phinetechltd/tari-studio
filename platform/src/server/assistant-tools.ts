import "server-only";

import { readFile } from "node:fs/promises";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { untrusted } from "@/lib/assistant-guard";
import { toolAllowed, type AssistantConfig, type AssistantToolKey, type Tier } from "@/lib/assistant-config";
import { db } from "@/lib/db";
import { formatKES, parseAmountToCents } from "@/lib/money";
import { can, type Permission, type Principal } from "@/lib/rbac";
import { MODES } from "@/lib/generation-models";
import { scriptText } from "@/lib/prompt-recipes";
import { checkScript, cleanConcept, conceptPrompt, conceptText, studioRequestFrom, studioRequestSummary } from "@/lib/studio-request";
import { orgIdOf } from "@/lib/tenant";
import { cleanListHref, readListQuery, type ListSpec } from "@/lib/list-query";
import { CAMPAIGN_LIST, CHARACTER_LIST, STORY_LIST, STORY_STAGES } from "@/lib/list-specs";
import { pageRequest } from "@/lib/pagination";

import { createBrand, updateBrand } from "./brands";
import { addCharacterImages, characterSchema, createCharacter } from "./characters";
import { addProductImages, createProduct, productSchema } from "./products";
import { modelsForMode } from "./ai-models";
import { creditsFor } from "./generation";
import { getPricing } from "./pricing-store";
import { resolveKey } from "./storage";
import { archiveStory, listStoriesPage, produceScene, renameStory, restoreStory, setStoryBrand } from "./stories";
import { createThread, listThreads, ownedThread, postMessage, quoteFromRequest } from "./studio";
import { addTemplateImages, createOrgTemplate, orgTemplateSchema } from "./templates";

/**
 * What the assistant can do. Every tool is declared here and nowhere else; the model cannot name one that
 * is not in this table, and every call is checked again on the server:
 *
 *  - the person must hold the permission (and the module) the same action needs anywhere else in the app;
 *  - the organisation always comes from the signed-in session, never from the model's arguments;
 *  - ids the model supplies are looked up inside the organisation, so another team's ids find nothing;
 *  - arguments are validated and size-limited;
 *  - tools that read return only fields meant for the model (no stock numbers, no contact details);
 *  - tools that save do NOT save: `propose` returns a plain-words summary, and the change happens only
 *    when the person presses Apply, which runs `apply` again under their own permissions.
 */

export interface ToolContext {
  principal: Principal;
  organizationId: string;
  tier: Tier;
  /** Pictures the person attached to this message or earlier ones in the chat (stored files) */
  pictures: Array<{ key: string; mimeType: string }>;
}

export interface Proposal {
  tool: AssistantToolKey;
  args: Record<string, unknown>;
  summary: string;
  /** "link": applying only opens a screen */
  kind: "change" | "link";
  href?: string;
}

interface ToolSpec {
  key: AssistantToolKey;
  /** What the model is told about it */
  description: string;
  argsHint: string;
  permission: Permission;
  /** READ returns data to the model; PROPOSE/LINK/GENERATE return a proposal for the person */
  kind: "READ" | "PROPOSE" | "LINK" | "GENERATE";
  run?: (ctx: ToolContext, raw: unknown) => Promise<string>;
  propose?: (ctx: ToolContext, raw: unknown) => Promise<Proposal>;
  apply?: (ctx: ToolContext, args: Record<string, unknown>) => Promise<{ message: string; href?: string }>;
}

const text = (max: number) => z.string().trim().max(max);
const idString = z.string().trim().min(1).max(40);

async function ownedBrandId(ctx: ToolContext, id: string | undefined | null): Promise<string | null> {
  if (!id) return null;
  const b = await db.brand.findFirst({ where: { id, organizationId: ctx.organizationId, status: "ACTIVE" }, select: { id: true } });
  if (!b) throw new ApiError(422, "VALIDATION_FAILED", "That brand is not one of this team's brands.");
  return b.id;
}

/** The picture the person uploaded, read back as a File so it passes the same checks as any upload. */
async function uploadedPicture(ctx: ToolContext): Promise<File | null> {
  const pic = ctx.pictures[ctx.pictures.length - 1];
  if (!pic) return null;
  const bytes = await readFile(resolveKey(pic.key));
  return new File([new Uint8Array(bytes)], "assistant-upload", { type: pic.mimeType });
}

// ── reading ─────────────────────────────────────────────────────────────

const listBrands: ToolSpec = {
  key: "list_brands",
  description: "Lists this team's active brands with their slogan and voice notes.",
  argsHint: "{}",
  permission: "brand:read",
  kind: "READ",
  async run(ctx) {
    const rows = await db.brand.findMany({ where: { organizationId: ctx.organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, take: 25, select: { id: true, name: true, slogan: true, website: true, guidelines: true } });
    if (rows.length === 0) return untrusted("brands", "(this team has no brands yet)");
    return untrusted(
      "brands",
      rows
        .map((b) => {
          const g = (b.guidelines ?? {}) as Record<string, unknown>;
          const voice = typeof g.voice === "string" ? g.voice : "";
          return `- id=${b.id} | ${b.name}${b.slogan ? ` | slogan: ${b.slogan}` : ""}${voice ? ` | voice: ${voice}` : ""}${b.website ? ` | ${b.website}` : ""}`;
        })
        .join("\n"),
    );
  },
};

const listProducts: ToolSpec = {
  key: "list_products",
  description: "Lists this team's active products with price and short description.",
  argsHint: '{"brandId": "optional brand id"}',
  permission: "product:read",
  kind: "READ",
  async run(ctx, raw) {
    const { brandId } = z.object({ brandId: idString.optional() }).parse(raw ?? {});
    const rows = await db.catalogueItem.findMany({
      where: { organizationId: ctx.organizationId, status: "ACTIVE", ...(brandId ? { brandId } : {}) },
      orderBy: { name: "asc" },
      take: 40,
      select: { id: true, name: true, priceCents: true, description: true, brandId: true },
    });
    if (rows.length === 0) return untrusted("products", "(no products found)");
    return untrusted("products", rows.map((p) => `- id=${p.id} | ${p.name} | ${p.priceCents === null ? "price on request" : formatKES(p.priceCents)}${p.description ? ` | ${p.description.slice(0, 160)}` : ""}`).join("\n"));
  },
};

const listCharacters: ToolSpec = {
  key: "list_characters",
  description: "Lists this team's characters with their descriptions.",
  argsHint: "{}",
  permission: "character:read",
  kind: "READ",
  async run(ctx) {
    const rows = await db.character.findMany({ where: { organizationId: ctx.organizationId, archivedAt: null }, orderBy: { name: "asc" }, take: 25, select: { id: true, name: true, description: true } });
    if (rows.length === 0) return untrusted("characters", "(no characters yet)");
    return untrusted("characters", rows.map((c) => `- id=${c.id} | ${c.name}${c.description ? ` | ${c.description.slice(0, 160)}` : ""}`).join("\n"));
  },
};

// ── prompts ─────────────────────────────────────────────────────────────

const improvePromptArgs = z.object({ prompt: text(1500).min(5), kind: z.enum(["image", "video"]).default("image") });

const improvePrompt: ToolSpec = {
  key: "improve_prompt",
  description: "Shows the person a better prompt, with a button that opens it in the Studio. You write the improved prompt yourself.",
  argsHint: '{"prompt": "the improved prompt", "kind": "image" | "video"}',
  permission: "ai:generate",
  kind: "LINK",
  async propose(_ctx, raw) {
    const a = improvePromptArgs.parse(raw);
    return {
      tool: "improve_prompt",
      args: a,
      kind: "link",
      summary: `Open in the Studio: “${a.prompt.slice(0, 200)}”`,
      href: `/content?prompt=${encodeURIComponent(a.prompt.slice(0, 1500))}`,
    };
  },
};

/**
 * The screens the assistant may send a link to. List pages only — the model
 * cannot know an id, so detail pages and anything else are refused here.
 */
const OPEN_PATHS: ReadonlySet<string> = new Set([
  "/app",
  "/content",
  "/content/assets",
  "/app/assistant",
  "/app/social",
  "/app/inbox",
  "/app/automations",
  "/app/autopilot",
  "/app/autopilot/new",
  "/app/campaigns",
  "/app/campaigns/new",
  "/app/leads",
  "/app/brands",
  "/app/brands/new",
  "/app/characters",
  "/app/characters/new",
  "/app/products",
  "/app/products/new",
  "/app/templates",
  "/app/templates/new",
  "/app/orders",
  "/app/team",
  "/app/teams",
  "/settings",
  "/billing",
  "/account",
  "/security",
  "/setup",
  "/app/stories",
  "/app/stories/new",
]);

/** Lists whose sort, search and filters the assistant may set in a link, checked against the list's own spec. */
const LIST_PATHS: Record<string, ListSpec> = { "/app/stories": STORY_LIST, "/app/characters": CHARACTER_LIST, "/app/campaigns": CAMPAIGN_LIST };

/** One record's page, found only inside the person's own team (another team's id finds nothing). */
async function ownedRecordHref(ctx: ToolContext, path: string, query: string): Promise<string | null> {
  const org = ctx.organizationId;
  let m = path.match(/^\/app\/stories\/([\w-]{1,40})$/);
  if (m) return (await db.story.findFirst({ where: { id: m[1], organizationId: org }, select: { id: true } })) ? path : null;
  m = path.match(/^\/app\/characters\/([\w-]{1,40})$/);
  if (m) return can(ctx.principal, "character:read") && (await db.character.findFirst({ where: { id: m[1], organizationId: org }, select: { id: true } })) ? path : null;
  m = path.match(/^\/app\/campaigns\/([\w-]{1,40})$/);
  if (m) return can(ctx.principal, "campaign:read") && (await db.campaign.findFirst({ where: { id: m[1], organizationId: org }, select: { id: true } })) ? path : null;
  if (path === "/content" && query) {
    const params = new URLSearchParams(query);
    const project = params.get("project");
    if (!project || [...params.keys()].some((k) => k !== "project")) return null;
    return (await db.studioThread.findFirst({ where: { id: project, organizationId: org }, select: { id: true } })) ? `/content?project=${project}` : null;
  }
  return null;
}

const openPageArgs = z.object({
  path: z.string().trim().min(1).max(240),
  label: text(80).optional(),
});

/** Where a path the model asked for may go: a fixed screen, a list with allowed filters, or one of this team's records. */
export async function resolveOpenPath(ctx: ToolContext, raw: string): Promise<string | null> {
  const [pathPart, ...rest] = raw.trim().split("?");
  const path = pathPart!.replace(/\/+$/, "") || "/";
  const query = rest.join("?");
  if (LIST_PATHS[path] && query) return cleanListHref(path, LIST_PATHS[path]!, query);
  if (OPEN_PATHS.has(path) && !query) return path;
  return ownedRecordHref(ctx, path, query);
}

const openPageTool: ToolSpec = {
  key: "open_page",
  description:
    "Offers a button that opens a screen of the app, to guide the person: the Studio (/content, or /content?project=<id> for one Studio project), the Media library (/content/assets), Stories (/app/stories, or /app/stories/<id> for one story), Social (/app/social), Inbox, Automations, Autopilot, Campaigns, Leads, Brands, Characters, Products, Templates, Orders, Team, Settings, Billing. Lists can open sorted or filtered: /app/stories?stage=ready|writing|choose|failed&sort=updated|newest|oldest|title&q=<words> (show=archived for archived ones), /app/characters?q=<words>&sort=updated|name|newest, /app/campaigns?status=ACTIVE|DRAFT|PAUSED|COMPLETED|ARCHIVED&sort=newest|oldest|name|starts&q=<words>. Ids come from the list tools. Use it when the next step lives on another screen.",
  argsHint: '{"path": "/app/stories?stage=ready", "label": "Your finished storybooks"}',
  permission: "org:read",
  kind: "LINK",
  async propose(ctx, raw) {
    const a = openPageArgs.parse(raw);
    const href = await resolveOpenPath(ctx, a.path);
    if (!href) throw new ApiError(422, "VALIDATION_FAILED", "That screen, filter or record is not one the assistant can open. Use a path from the list, and ids from the list tools.");
    return { tool: "open_page", args: { path: href }, kind: "link", summary: `Open ${a.label ?? href}: press to go there.`, href };
  },
};

// ── stories and Studio projects ─────────────────────────────────────────

const STAGE_OF: Record<string, string> = Object.fromEntries(
  Object.entries({ writing: "being written", choose: "waiting for a direction to be picked", ready: "storybook ready", failed: "needs a retry" }).flatMap(([k, label]) =>
    STORY_STAGES[k as keyof typeof STORY_STAGES].map((st) => [st, label]),
  ),
);

const listStoriesArgs = z.object({
  q: text(80).optional(),
  stage: z.enum(["writing", "choose", "ready", "failed"]).optional(),
  archived: z.boolean().optional(),
});

const listStoriesTool: ToolSpec = {
  key: "list_stories",
  description: "Lists this team's stories (up to 20, recently changed first): id, title, stage, scenes, brand. Filter by words (q), by stage (writing, choose, ready, failed), or archived true for archived ones.",
  argsHint: '{"q": "optional words", "stage": "ready", "archived": false}',
  permission: "ai:generate",
  kind: "READ",
  async run(ctx, raw) {
    const a = listStoriesArgs.parse(raw ?? {});
    const query = readListQuery(STORY_LIST, { q: a.q, stage: a.stage, show: a.archived ? "archived" : undefined });
    const page = await listStoriesPage(ctx.organizationId, query, pageRequest(1, 20));
    if (!page.items.length) return query.q || a.stage || a.archived ? "No stories match." : "This team has no stories yet. They start at /app/stories/new.";
    const lines = page.items.map((r) => `- ${r.id} · ${r.title} · ${STAGE_OF[r.status] ?? r.status}${r.scenes ? ` · ${r.scenes} scenes` : ""}${r.brand ? ` · brand ${r.brand.name}` : ""}`);
    return untrusted("team stories", `${page.total} match${page.total === 1 ? "es" : ""}${page.total > 20 ? " (first 20 shown)" : ""}:\n${lines.join("\n")}`);
  },
};

const listProjectsArgs = z.object({ q: text(80).optional(), archived: z.boolean().optional() });

const listProjectsTool: ToolSpec = {
  key: "list_projects",
  description: "Lists this team's Studio projects (up to 20, recently changed first): id, title, how many pictures and clips. Filter by words in the title (q), or archived true.",
  argsHint: '{"q": "optional words", "archived": false}',
  permission: "ai:generate",
  kind: "READ",
  async run(ctx, raw) {
    const a = listProjectsArgs.parse(raw ?? {});
    const rows = (await listThreads(ctx.organizationId, { archived: a.archived ?? false, q: a.q || undefined })).slice(0, 20);
    if (!rows.length) return a.q || a.archived ? "No projects match." : "This team has no Studio projects yet.";
    return untrusted("studio projects", rows.map((t) => `- ${t.id} · ${t.title} · ${t.clips} made`).join("\n"));
  },
};

const organizeStoryArgs = z
  .object({
    storyId: idString,
    title: text(120).min(2).optional(),
    /** true archives, false restores */
    archived: z.boolean().optional(),
    /** A brand id from list_brands, or null to take it off any brand */
    brandId: idString.nullable().optional(),
  })
  .refine((a) => a.title !== undefined || a.archived !== undefined || a.brandId !== undefined, "Say what to change: title, archived or brandId.");

const organizeStoryTool: ToolSpec = {
  key: "organize_story",
  description: "Proposes tidying one story: a new title, archived true (hides it; nothing is deleted) or false (brings it back), and brandId to file it under a brand (null for none). Ids from list_stories and list_brands. Saved only when the person presses Apply.",
  argsHint: '{"storyId": "...", "title": "optional", "archived": true, "brandId": "optional or null"}',
  permission: "ai:generate",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = organizeStoryArgs.parse(raw);
    const story = await db.story.findFirst({ where: { id: a.storyId, organizationId: ctx.organizationId }, select: { title: true, archivedAt: true } });
    if (!story) throw new ApiError(422, "VALIDATION_FAILED", "That story is not one of this team's stories.");
    const brand = a.brandId ? await db.brand.findFirst({ where: { id: a.brandId, organizationId: ctx.organizationId, status: "ACTIVE" }, select: { name: true } }) : null;
    if (a.brandId && !brand) throw new ApiError(422, "VALIDATION_FAILED", "That brand is not one of this team's brands.");
    if (story.archivedAt && a.archived !== false && (a.title || a.brandId !== undefined)) throw new ApiError(422, "VALIDATION_FAILED", "That story is archived. Restore it first (archived false).");
    const parts = [
      a.title && `rename it to “${a.title}”`,
      a.brandId !== undefined && (brand ? `file it under ${brand.name}` : "take it off its brand"),
      a.archived === true && "archive it (it leaves the Stories list; nothing is deleted)",
      a.archived === false && "bring it back to the Stories list",
    ].filter(Boolean);
    return { tool: "organize_story", args: a, kind: "change", summary: `Story “${story.title}”: ${parts.join(", ")}.` };
  },
  async apply(ctx, args) {
    const a = organizeStoryArgs.parse(args);
    if (a.archived === false) await restoreStory(ctx.principal, a.storyId);
    if (a.title) await renameStory(ctx.principal, a.storyId, a.title);
    if (a.brandId !== undefined) await setStoryBrand(ctx.principal, a.storyId, a.brandId);
    if (a.archived === true) {
      await archiveStory(ctx.principal, a.storyId);
      return { message: "Archived. It is under Archived on the Stories page.", href: "/app/stories?show=archived" };
    }
    return { message: "Done.", href: `/app/stories/${a.storyId}` };
  },
};

const organizeProjectArgs = z
  .object({ projectId: idString, title: text(120).min(1).optional(), archived: z.boolean().optional() })
  .refine((a) => a.title !== undefined || a.archived !== undefined, "Say what to change: title or archived.");

const organizeProjectTool: ToolSpec = {
  key: "organize_project",
  description: "Proposes tidying one Studio project: a new title, or archived true (hides it; its pictures and clips stay in the Media library) or false (brings it back). Ids from list_projects. Saved only when the person presses Apply.",
  argsHint: '{"projectId": "...", "title": "optional", "archived": true}',
  permission: "ai:generate",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = organizeProjectArgs.parse(raw);
    const t = await db.studioThread.findFirst({ where: { id: a.projectId, organizationId: ctx.organizationId }, select: { title: true } });
    if (!t) throw new ApiError(422, "VALIDATION_FAILED", "That project is not one of this team's Studio projects.");
    const parts = [a.title && `rename it to “${a.title}”`, a.archived === true && "archive it (its pictures and clips stay in the Media library)", a.archived === false && "bring it back"].filter(Boolean);
    return { tool: "organize_project", args: a, kind: "change", summary: `Studio project “${t.title}”: ${parts.join(", ")}.` };
  },
  async apply(ctx, args) {
    const a = organizeProjectArgs.parse(args);
    const t = await ownedThread(ctx.organizationId, a.projectId);
    await db.studioThread.update({
      where: { id: t.id },
      data: { ...(a.title ? { title: a.title } : {}), ...(a.archived === undefined ? {} : { archivedAt: a.archived ? new Date() : null }) },
    });
    return { message: "Done.", href: a.archived ? "/content" : `/content?project=${t.id}` };
  },
};

const produceSceneArgs = z.object({ storyId: idString, scene: z.coerce.number().int().min(1).max(200) });

const produceSceneTool: ToolSpec = {
  key: "produce_scene",
  description: "Prepares one scene of a finished storybook as a clip in the Studio (scene is its number, from 1), with the story's characters, look and the scene's picture. The person sees the price and nothing is charged until they press Generate there.",
  argsHint: '{"storyId": "...", "scene": 1}',
  permission: "ai:generate",
  kind: "GENERATE",
  async propose(ctx, raw) {
    const a = produceSceneArgs.parse(raw);
    const story = await db.story.findFirst({ where: { id: a.storyId, organizationId: ctx.organizationId, archivedAt: null }, select: { title: true, status: true } });
    if (!story) throw new ApiError(422, "VALIDATION_FAILED", "That story is not one of this team's stories.");
    if (story.status !== "READY") throw new ApiError(422, "VALIDATION_FAILED", "That storybook is not ready yet, so its scenes cannot be made.");
    const row = await db.storyScene.findFirst({ where: { storyId: a.storyId, position: a.scene }, select: { data: true } });
    if (!row) throw new ApiError(422, "VALIDATION_FAILED", `That story has no scene ${a.scene}.`);
    const title = String((row.data as { title?: unknown } | null)?.title ?? "").slice(0, 80);
    return { tool: "produce_scene", args: a, kind: "change", summary: `Prepare scene ${a.scene}${title ? ` (“${title}”)` : ""} of “${story.title}” as a clip in the Studio. You see the price before anything is charged.` };
  },
  async apply(ctx, args) {
    const a = produceSceneArgs.parse(args);
    const row = await db.storyScene.findFirst({ where: { storyId: a.storyId, position: a.scene, organizationId: ctx.organizationId }, select: { id: true } });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Scene not found.");
    const { story } = await produceScene(ctx.principal, a.storyId, row.id);
    const threadId = (await db.story.findUnique({ where: { id: story.id }, select: { threadId: true } }))?.threadId;
    return { message: "The scene is ready in the Studio. Check the price and press Generate.", href: threadId ? `/content?project=${threadId}` : `/app/stories/${story.id}` };
  },
};

// ── brands ──────────────────────────────────────────────────────────────

const brandFields = z.object({
  slogan: text(160).optional(),
  voice: text(500).optional(),
  dos: text(500).optional(),
  donts: text(500).optional(),
  colors: text(200).optional(),
  website: z.string().trim().url().max(300).optional(),
});
const updateBrandArgs = brandFields.extend({ brandId: idString.optional() });

const describeBrandFields = (a: z.infer<typeof brandFields>) =>
  Object.entries({ Slogan: a.slogan, Voice: a.voice, Always: a.dos, Never: a.donts, Colours: a.colors, Website: a.website })
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ");

const updateBrandTool: ToolSpec = {
  key: "update_brand",
  description: "Proposes details for a brand (slogan, voice, always/never, colours, website), for example read from a picture the person attached. Only fill what you can actually see or were told. Leave brandId out to use the team's only brand.",
  argsHint: '{"brandId": "optional", "slogan": "...", "voice": "...", "dos": "...", "donts": "...", "colors": "...", "website": "https://..."}',
  permission: "brand:write",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = updateBrandArgs.parse(raw);
    if (!describeBrandFields(a)) throw new ApiError(422, "VALIDATION_FAILED", "Nothing to fill in.");
    let brandId = await ownedBrandId(ctx, a.brandId);
    if (!brandId) {
      const brands = await db.brand.findMany({ where: { organizationId: ctx.organizationId, status: "ACTIVE" }, select: { id: true }, take: 2 });
      if (brands.length !== 1) throw new ApiError(422, "VALIDATION_FAILED", "Say which brand to fill in (use list_brands first).");
      brandId = brands[0]!.id;
    }
    const b = await db.brand.findUniqueOrThrow({ where: { id: brandId }, select: { name: true } });
    return { tool: "update_brand", args: { ...a, brandId }, kind: "change", summary: `Update brand “${b.name}” — ${describeBrandFields(a)}` };
  },
  async apply(ctx, args) {
    const a = updateBrandArgs.parse(args);
    const brandId = await ownedBrandId(ctx, a.brandId);
    if (!brandId) throw new ApiError(422, "VALIDATION_FAILED", "Brand missing.");
    const existing = await db.brand.findUniqueOrThrow({ where: { id: brandId }, select: { guidelines: true, name: true } });
    const g = { ...((existing.guidelines ?? {}) as Record<string, unknown>) };
    if (a.voice) g.voice = a.voice;
    if (a.dos) g.dos = a.dos;
    if (a.donts) g.donts = a.donts;
    if (a.colors) g.colors = a.colors;
    await updateBrand(ctx.principal, brandId, { ...(a.slogan ? { slogan: a.slogan } : {}), ...(a.website ? { website: a.website } : {}), guidelines: g });
    return { message: `Saved to ${existing.name}.`, href: `/app/brands/${brandId}/edit` };
  },
};

const createBrandArgs = brandFields.extend({ name: text(120).min(2) });

const createBrandTool: ToolSpec = {
  key: "create_brand",
  description: "Proposes a new brand.",
  argsHint: '{"name": "...", "slogan": "...", "voice": "...", "colors": "...", "website": "https://..."}',
  permission: "brand:write",
  kind: "PROPOSE",
  async propose(_ctx, raw) {
    const a = createBrandArgs.parse(raw);
    return { tool: "create_brand", args: a, kind: "change", summary: `Create brand “${a.name}”${describeBrandFields(a) ? ` — ${describeBrandFields(a)}` : ""}` };
  },
  async apply(ctx, args) {
    const a = createBrandArgs.parse(args);
    const g: Record<string, unknown> = {};
    if (a.voice) g.voice = a.voice;
    if (a.dos) g.dos = a.dos;
    if (a.donts) g.donts = a.donts;
    if (a.colors) g.colors = a.colors;
    const brand = await createBrand({ organizationId: ctx.organizationId, name: a.name, slogan: a.slogan, website: a.website, guidelines: Object.keys(g).length ? g : undefined, createdById: ctx.principal.userId });
    return { message: `Created ${a.name}.`, href: `/app/brands/${brand.id}/edit?new=1` };
  },
};

// ── characters, templates, products ─────────────────────────────────────

const createCharacterArgs = z.object({
  name: text(80).min(2),
  description: text(600).default(""),
  brandId: idString.optional(),
  useUploadedPicture: z.boolean().default(false),
});

const createCharacterTool: ToolSpec = {
  key: "create_character",
  description: "Proposes a character: a name and a description of how they look and act. Set useUploadedPicture true to keep the picture the person attached as the character's image.",
  argsHint: '{"name": "...", "description": "how they look and act", "brandId": "optional", "useUploadedPicture": true|false}',
  permission: "character:write",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = createCharacterArgs.parse(raw);
    await ownedBrandId(ctx, a.brandId);
    if (a.useUploadedPicture && ctx.pictures.length === 0) throw new ApiError(422, "VALIDATION_FAILED", "There is no uploaded picture to use.");
    return { tool: "create_character", args: a, kind: "change", summary: `Create character “${a.name}”${a.description ? ` — ${a.description.slice(0, 200)}` : ""}${a.useUploadedPicture ? " (with your picture)" : ""}` };
  },
  async apply(ctx, args) {
    const a = createCharacterArgs.parse(args);
    const brandId = await ownedBrandId(ctx, a.brandId);
    const c = await createCharacter(ctx.principal, characterSchema.parse({ name: a.name, description: a.description, brandId }));
    let note = "";
    if (a.useUploadedPicture) {
      const file = await uploadedPicture(ctx);
      if (file) {
        try {
          await addCharacterImages(ctx.principal, c.id, [file]);
        } catch (e) {
          note = ` The picture could not be added (${e instanceof ApiError ? e.message : "it did not pass the image checks"}).`;
        }
      }
    }
    return { message: `Created ${a.name}.${note}`, href: `/app/characters/${c.id}` };
  },
};

const createTemplateArgs = z.object({
  title: text(120).min(3),
  description: text(1500).min(10),
  promptHint: text(600).optional(),
  category: text(60).optional(),
  useUploadedPicture: z.boolean().default(false),
});

const createTemplateTool: ToolSpec = {
  key: "create_template",
  description: "Proposes a private template: a title, a description of the look, and a prompt hint that is put in front of prompts. Set useUploadedPicture true to add the attached picture as its first image.",
  argsHint: '{"title": "...", "description": "what the look is for", "promptHint": "words put in front of prompts", "category": "optional", "useUploadedPicture": true|false}',
  permission: "template:read",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = createTemplateArgs.parse(raw);
    if (a.useUploadedPicture && ctx.pictures.length === 0) throw new ApiError(422, "VALIDATION_FAILED", "There is no uploaded picture to use.");
    return { tool: "create_template", args: a, kind: "change", summary: `Create private template “${a.title}” — ${a.description.slice(0, 200)}${a.promptHint ? ` | hint: ${a.promptHint.slice(0, 120)}` : ""}` };
  },
  async apply(ctx, args) {
    const a = createTemplateArgs.parse(args);
    const t = await createOrgTemplate(ctx.principal, orgTemplateSchema.parse({ title: a.title, description: a.description, promptHint: a.promptHint ?? null, category: a.category ?? null, status: "DRAFT", visibility: "PRIVATE" }));
    let note = "";
    if (a.useUploadedPicture) {
      const file = await uploadedPicture(ctx);
      if (file) {
        try {
          await addTemplateImages(ctx.principal, t.id, [file], null);
        } catch (e) {
          note = ` The picture could not be added (${e instanceof ApiError ? e.message : "it did not pass the image checks"}).`;
        }
      }
    }
    return { message: `Created the template “${a.title}” as a private draft.${note}`, href: `/app/templates/${t.id}/edit` };
  },
};

const createProductArgs = z.object({
  brandId: idString.optional(),
  name: text(200).min(1),
  description: text(1500).optional(),
  priceKes: z.union([z.number().min(0).max(100_000_000), z.string().max(20)]).optional(),
  category: text(80).optional(),
  useUploadedPicture: z.boolean().default(false),
});

const createProductTool: ToolSpec = {
  key: "create_product",
  description: "Proposes a product with a price in KES and a description taken only from what the person said or showed. Set useUploadedPicture true to keep the attached picture as its image.",
  argsHint: '{"brandId": "optional if the team has one brand", "name": "...", "description": "...", "priceKes": 750, "category": "optional", "useUploadedPicture": true|false}',
  permission: "product:write",
  kind: "PROPOSE",
  async propose(ctx, raw) {
    const a = createProductArgs.parse(raw);
    let brandId = await ownedBrandId(ctx, a.brandId);
    if (!brandId) {
      const brands = await db.brand.findMany({ where: { organizationId: ctx.organizationId, status: "ACTIVE" }, select: { id: true }, take: 2 });
      if (brands.length !== 1) throw new ApiError(422, "VALIDATION_FAILED", "Say which brand the product belongs to.");
      brandId = brands[0]!.id;
    }
    const price = a.priceKes === undefined ? null : parseAmountToCents(String(a.priceKes));
    if (price === undefined) throw new ApiError(422, "VALIDATION_FAILED", "The price is not a number.");
    if (a.useUploadedPicture && ctx.pictures.length === 0) throw new ApiError(422, "VALIDATION_FAILED", "There is no uploaded picture to use.");
    return {
      tool: "create_product",
      args: { ...a, brandId },
      kind: "change",
      summary: `Add product “${a.name}”${price !== null ? ` at ${formatKES(price, { decimals: price % 100 !== 0 })}` : ""}${a.description ? ` — ${a.description.slice(0, 160)}` : ""}`,
    };
  },
  async apply(ctx, args) {
    const a = createProductArgs.parse(args);
    const brandId = await ownedBrandId(ctx, a.brandId);
    if (!brandId) throw new ApiError(422, "VALIDATION_FAILED", "Brand missing.");
    const price = a.priceKes === undefined ? null : parseAmountToCents(String(a.priceKes));
    if (price === undefined) throw new ApiError(422, "VALIDATION_FAILED", "The price is not a number.");
    const p = await createProduct(ctx.principal, productSchema.parse({ brandId, name: a.name, description: a.description, priceCents: price, category: a.category }));
    let note = "";
    if (a.useUploadedPicture) {
      const file = await uploadedPicture(ctx);
      if (file) {
        try {
          await addProductImages(ctx.principal, p.id, [file]);
        } catch (e) {
          note = ` The picture could not be added (${e instanceof ApiError ? e.message : "it did not pass the image checks"}).`;
        }
      }
    }
    return { message: `Added ${a.name}.${note}`, href: `/app/products/${p.id}` };
  },
};

// ── images ──────────────────────────────────────────────────────────────

const createImageArgs = z.object({
  prompt: text(1500).min(5),
  aspectRatio: z.enum(["1:1", "9:16", "16:9", "3:4", "4:3"]).default("1:1"),
  brandId: idString.optional(),
  productId: idString.optional(),
  characterIds: z.array(idString).max(3).optional(),
});

const createImageTool: ToolSpec = {
  key: "create_image",
  description: "Prepares an image in the Studio from a prompt you write (optionally with a brand, product or characters). The person sees the credit cost and nothing is charged until they press Generate in the Studio.",
  argsHint: '{"prompt": "...", "aspectRatio": "1:1|9:16|16:9|3:4|4:3", "brandId": "optional", "productId": "optional", "characterIds": ["optional"]}',
  permission: "ai:generate",
  kind: "GENERATE",
  async propose(ctx, raw) {
    const a = createImageArgs.parse(raw);
    return { tool: "create_image", args: a, kind: "change", summary: `Prepare an image in the Studio (${a.aspectRatio}): “${a.prompt.slice(0, 200)}”. You see the price before anything is charged.` };
  },
  async apply(ctx, args) {
    const a = createImageArgs.parse(args);
    const thread = await createThread(ctx.organizationId, ctx.principal.userId, a.prompt.slice(0, 60));
    await postMessage(ctx.organizationId, thread.id, `/image ${a.prompt}, ${a.aspectRatio}`, {
      context: { brandId: a.brandId ?? null, productId: a.productId ?? null, characterIds: a.characterIds ?? [] },
    });
    return { message: "The image is ready to generate in the Studio. Check the price and press Generate.", href: `/content?project=${thread.id}` };
  },
};

// ── scripts, concepts and the Studio ────────────────────────────────────

const writeScriptArgs = z.object({ script: z.unknown(), seconds: z.coerce.number().int().min(4).max(30).optional() });

const writeScriptTool: ToolSpec = {
  key: "write_script",
  description:
    "Checks a video script you wrote or revised and returns it tidied, timed to fit one video (up to 30 s). Write the whole script each time, also when revising: title, 1 to 8 scenes with start and end seconds, visual (what is seen), dialogue [{speaker, line}], voiceover, sfx, onScreenText [short words], and an optional tagline. Show the person the returned script; when they want it made, call send_to_studio with it.",
  argsHint: '{"script": {"title": "...", "scenes": [{"start": 0, "end": 5, "visual": "...", "dialogue": [{"speaker": "Amina", "line": "..."}], "voiceover": "...", "sfx": "...", "onScreenText": ["..."]}], "tagline": "..."}, "seconds": 15}',
  permission: "ai:generate",
  kind: "READ",
  async run(_ctx, raw) {
    const a = writeScriptArgs.parse(raw ?? {});
    const checked = checkScript(a.script, a.seconds);
    if ("error" in checked) throw new ApiError(422, "VALIDATION_FAILED", checked.error);
    return `Script checked: ${checked.script.scenes.length} scene${checked.script.scenes.length === 1 ? "" : "s"}, ${checked.seconds} seconds. Show it to the person as below. To make it, call send_to_studio with mode "video" and this script.\n\n${scriptText(checked.script)}\n\nAs JSON: ${JSON.stringify(checked.script)}`;
  },
};

const draftConceptTool: ToolSpec = {
  key: "draft_concept",
  description:
    "Checks an ad concept you drafted and returns it tidied: title, hook (the first seconds), idea, visuals (2 to 6 beats), callToAction, audience, kind (image or video), seconds and aspectRatio. Offer two or three when the person is unsure, then refine the one they pick. To make it, call send_to_studio with the concept.",
  argsHint: '{"title": "...", "hook": "...", "idea": "...", "visuals": ["...", "..."], "callToAction": "...", "audience": "...", "kind": "video", "seconds": 15, "aspectRatio": "9:16"}',
  permission: "ai:generate",
  kind: "READ",
  async run(_ctx, raw) {
    const c = cleanConcept(raw);
    if (!c) throw new ApiError(422, "VALIDATION_FAILED", "A concept needs a title, a hook, the idea (a sentence or more) and at least one visual beat.");
    return `Concept checked. Show it to the person:\n\n${conceptText(c)}\n\nAs JSON: ${JSON.stringify(c)}`;
  },
};

/** The request with the concept's words when no prompt was written, and the concept's kind and shape. */
function requestArgs(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = { ...(raw as Record<string, unknown>) };
  const concept = r.concept === undefined ? null : cleanConcept(r.concept);
  if (concept) {
    if (typeof r.prompt !== "string" || r.prompt.trim().length < 5) r.prompt = conceptPrompt(concept);
    r.mode ??= concept.kind;
  }
  return r;
}

const sendToStudioTool: ToolSpec = {
  key: "send_to_studio",
  description:
    "Puts a request in the Studio, ready to generate: mode image | video | animate (a video that starts from the product's or a character's picture), the prompt you wrote, seconds (4 to 30, videos only), aspectRatio, an optional modelKey, brandId, productId, characterIds and templateId (ids from the list tools), and a script (from write_script) or concept (from draft_concept). The person sees the price and presses Apply, then Generate in the Studio; nothing is charged before that.",
  argsHint: '{"mode": "video", "prompt": "...", "seconds": 15, "aspectRatio": "9:16", "brandId": "optional", "productId": "optional", "characterIds": ["optional"], "script": {"scenes": [...]}}',
  permission: "ai:generate",
  kind: "GENERATE",
  async propose(ctx, raw) {
    let r;
    try {
      r = studioRequestFrom(requestArgs(raw));
    } catch (e) {
      if (e instanceof z.ZodError) throw e;
      throw new ApiError(422, "VALIDATION_FAILED", (e as Error).message);
    }
    // Names of what it uses, from this team's own records only (another team's ids find nothing).
    const [brand, product, characters] = await Promise.all([
      r.brandId ? db.brand.findFirst({ where: { id: r.brandId, organizationId: ctx.organizationId, status: "ACTIVE" }, select: { name: true } }) : null,
      r.productId ? db.catalogueItem.findFirst({ where: { id: r.productId, organizationId: ctx.organizationId, status: "ACTIVE" }, select: { name: true } }) : null,
      r.characterIds.length ? db.character.findMany({ where: { id: { in: r.characterIds }, organizationId: ctx.organizationId, archivedAt: null }, select: { name: true } }) : [],
    ]);
    if (r.brandId && !brand) throw new ApiError(422, "VALIDATION_FAILED", "That brand is not one of this team's brands.");
    if (r.productId && !product) throw new ApiError(422, "VALIDATION_FAILED", "That product is not one of this team's products.");
    const mode = r.mode === "animate" ? "video" : r.mode;
    const options = await modelsForMode(mode);
    const model = options.find((m) => m.key === r.modelKey) ?? options[0] ?? null;
    if (!model) throw new ApiError(422, "VALIDATION_FAILED", `No ${MODES[mode].media === "IMAGE" ? "image" : "video"} model is available right now.`);
    let credits: number | null = null;
    try {
      credits = creditsFor(await getPricing(), mode, r.seconds ?? undefined, model);
    } catch {
      credits = null; // the Studio's quote fits the length to the model and shows the price
    }
    const uses = [brand && `brand ${brand.name}`, product && `product ${product.name}`, ...characters.map((c) => `character ${c.name}`)].filter((x): x is string => Boolean(x));
    return { tool: "send_to_studio", args: { ...r, modelKey: model.key }, kind: "change", summary: studioRequestSummary(r, { credits, model: model.label, uses }) };
  },
  async apply(ctx, args) {
    const r = studioRequestFrom(args);
    const { threadId } = await quoteFromRequest(ctx.organizationId, ctx.principal.userId, r);
    return { message: "It is ready in the Studio. Check the price and press Generate.", href: `/content?project=${threadId}` };
  },
};

export const TOOLS: Record<AssistantToolKey, ToolSpec> = {
  list_brands: listBrands,
  list_products: listProducts,
  list_characters: listCharacters,
  improve_prompt: improvePrompt,
  open_page: openPageTool,
  update_brand: updateBrandTool,
  create_brand: createBrandTool,
  create_character: createCharacterTool,
  create_template: createTemplateTool,
  create_product: createProductTool,
  create_image: createImageTool,
  write_script: writeScriptTool,
  draft_concept: draftConceptTool,
  send_to_studio: sendToStudioTool,
  list_stories: listStoriesTool,
  list_projects: listProjectsTool,
  organize_story: organizeStoryTool,
  organize_project: organizeProjectTool,
  produce_scene: produceSceneTool,
};

export function isToolKey(k: string): k is AssistantToolKey {
  return Object.prototype.hasOwnProperty.call(TOOLS, k);
}

/** The tools this person may use right now: switched on by the admin for their tier, and permitted by their role. */
export function toolsAvailable(config: AssistantConfig, tier: Tier, principal: Principal): ToolSpec[] {
  return (Object.values(TOOLS) as ToolSpec[]).filter((t) => toolAllowed(config, t.key, tier) && can(principal, t.permission));
}

export type ToolOutcome =
  | { kind: "text"; text: string }
  | { kind: "proposal"; proposal: Proposal }
  | { kind: "error"; message: string };

/** Runs one tool call asked for by the model. Anything wrong comes back as an error the model can read, never a crash. */
export async function runToolCall(ctx: ToolContext, config: AssistantConfig, toolName: string, rawArgs: unknown): Promise<ToolOutcome> {
  if (!isToolKey(toolName)) return { kind: "error", message: `There is no tool called "${toolName.slice(0, 40)}".` };
  const spec = TOOLS[toolName];
  if (!toolAllowed(config, toolName, ctx.tier)) {
    return { kind: "error", message: ctx.tier === "free" && config.tools[toolName]?.enabled ? `"${toolName}" is part of the premium assistant.` : `"${toolName}" is not available.` };
  }
  if (!can(ctx.principal, spec.permission)) return { kind: "error", message: `This person's role does not allow "${toolName}".` };
  try {
    if (spec.kind === "READ" && spec.run) return { kind: "text", text: await spec.run(ctx, rawArgs) };
    if (spec.propose) return { kind: "proposal", proposal: await spec.propose(ctx, rawArgs) };
    return { kind: "error", message: "That tool cannot be used here." };
  } catch (e) {
    if (e instanceof z.ZodError) return { kind: "error", message: `The arguments were not valid: ${e.issues.map((i) => `${i.path.join(".") || "args"} ${i.message}`).join("; ").slice(0, 300)}` };
    if (e instanceof ApiError) return { kind: "error", message: e.message };
    console.error("[assistant] tool failed", toolName, e);
    return { kind: "error", message: "That did not work." };
  }
}

/** Carries out a proposal the person approved, under their own permissions, re-validating everything. */
export async function applyProposal(ctx: ToolContext, config: AssistantConfig, toolName: string, args: Record<string, unknown>): Promise<{ message: string; href?: string }> {
  if (!isToolKey(toolName)) throw new ApiError(422, "VALIDATION_FAILED", "Unknown action.");
  const spec = TOOLS[toolName];
  if (!toolAllowed(config, toolName, ctx.tier)) throw new ApiError(403, "FORBIDDEN", "That action is no longer available.");
  if (!can(ctx.principal, spec.permission)) throw new ApiError(403, "FORBIDDEN", "Your role does not allow that.");
  if (spec.kind === "LINK") return { message: "Opening it.", href: (await spec.propose!(ctx, args)).href };
  if (!spec.apply) throw new ApiError(422, "VALIDATION_FAILED", "That action cannot be applied.");
  try {
    return await spec.apply(ctx, args);
  } catch (e) {
    if (e instanceof z.ZodError) throw new ApiError(422, "VALIDATION_FAILED", e.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ").slice(0, 300));
    throw e;
  }
}

export { orgIdOf };
