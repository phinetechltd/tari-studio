import "server-only";

import { db } from "@/lib/db";
import { choicePhrases, fillRecipe, hasSlots, languageOf, scriptToPrompt, slotsIn, type RecipeSlot, type StudioChoices, type VideoScript } from "@/lib/prompt-recipes";
import { MODES, type GenerationMode } from "@/lib/generation-models";

import { promptCharacters } from "./characters";
import { promptProduct } from "./products";
import { templateText } from "./templates";

/**
 * What a Studio request draws on (brand, product, characters, template), read
 * from the organisation's own records, and the deterministic prompt built from
 * it. The prompt director (prompt-director.ts) reads the same facts; when it is
 * not available, this prompt is what the model gets.
 */

/** The parts of a quote or asset that shape its prompt. */
export interface PromptMeta {
  mode: GenerationMode;
  /** The person's own words */
  prompt: string;
  templateId?: string | null;
  brandId?: string | null;
  productId?: string | null;
  characterIds?: string[];
  choices?: StudioChoices | null;
  revision?: { fromAssetId: string; change: string } | null;
  /** An approved script: a video is made from it, scene by scene */
  script?: VideoScript | null;
}

/** Asked of every picture and video: the faults image models make most often. */
export const QUALITY_CLAUSE = "Natural, anatomically correct hands with five fingers each; any words spelled exactly as given and clearly legible.";

export interface BrandFacts {
  name: string;
  slogan: string | null;
  voice: string | null;
  colours: string | null;
  audience: string | null;
  visualStyle: string | null;
  dos: string | null;
  donts: string | null;
}

const text = (g: Record<string, unknown>, key: string): string | null => (typeof g[key] === "string" && (g[key] as string).trim() ? (g[key] as string).trim() : null);
const bare = (s: string) => s.replace(/[.\s]+$/, "");

/** The brand's name, slogan and guideline fields (the brand form's "voice", "colors", "audience", "visualStyle", "dos", "donts"). */
export async function brandFacts(organizationId: string, brandId: string | null | undefined): Promise<BrandFacts | null> {
  if (!brandId) return null;
  const b = await db.brand.findFirst({ where: { id: brandId, organizationId }, select: { name: true, slogan: true, guidelines: true } });
  if (!b) return null;
  const g = (b.guidelines && typeof b.guidelines === "object" && !Array.isArray(b.guidelines) ? b.guidelines : {}) as Record<string, unknown>;
  return {
    name: b.name,
    slogan: b.slogan?.trim() || null,
    voice: text(g, "voice"),
    colours: text(g, "colors"),
    audience: text(g, "audience"),
    visualStyle: text(g, "visualStyle"),
    dos: text(g, "dos"),
    donts: text(g, "donts"),
  };
}

export interface PromptFacts {
  brand: BrandFacts | null;
  product: { name: string; description: string | null; details: string | null } | null;
  characters: Array<{ name: string; description: string | null }>;
  /** The template's text with its slots filled; `slots` lists what it already covers */
  template: { title: string; text: string; slots: string[]; recipe: boolean; raw: string; values: Partial<Record<RecipeSlot, string>> } | null;
}

/** Everything a request draws on, scoped to the organisation: anything not theirs is simply absent. */
export async function promptFacts(organizationId: string, meta: PromptMeta): Promise<PromptFacts> {
  const [brand, product, characters, template] = await Promise.all([
    brandFacts(organizationId, meta.brandId),
    meta.productId ? promptProduct(organizationId, meta.productId) : null,
    meta.characterIds?.length ? promptCharacters(organizationId, meta.characterIds) : [],
    meta.templateId ? templateText(meta.templateId, organizationId) : null,
  ]);
  const productFacts = product
    ? {
        name: product.name,
        description: product.description?.trim() || null,
        // Names and details only: prices and stock never reach a model.
        details: Object.entries(product.attributes).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(", ") || null,
      }
    : null;
  const chars = characters.map((c) => ({ name: c.name, description: c.description?.trim() || null }));
  let filled: PromptFacts["template"] = null;
  if (template) {
    const recipe = hasSlots(template.text);
    const values: Partial<Record<RecipeSlot, string>> = {
      idea: meta.prompt.trim(),
      brand: brand?.name ?? "",
      slogan: brand?.slogan ?? "",
      colours: brand?.colours ?? "",
      audience: brand?.audience ?? "",
      product: productFacts?.name ?? "",
      product_details: [productFacts?.description ? bare(productFacts.description).slice(0, 300) : "", productFacts?.details ?? ""].filter(Boolean).join("; "),
      character: chars.map((c) => (c.description ? `${c.name} (${bare(c.description)})` : c.name)).join(" and "),
    };
    filled = {
      title: template.title,
      recipe,
      raw: template.text,
      values,
      slots: recipe ? slotsIn(template.text) : [],
      text: recipe ? fillRecipe(template.text, values) : template.text.slice(0, 600),
    };
  }
  return { brand, product: productFacts, characters: chars, template: filled };
}

/**
 * The deterministic prompt: template text, brand, product, each character, the
 * Studio choices, then the person's words (unless the template's recipe already
 * placed them). The person's words always survive; the context is trimmed to
 * fit the 2,000-character limit.
 */
export async function composePrompt(organizationId: string, meta: PromptMeta): Promise<string> {
  const prompt = await composeParts(organizationId, meta);
  // "My exact words" sends only what the person chose; everything else also asks for clean hands and text, when it fits.
  if (meta.choices?.exact || !prompt || prompt.length + QUALITY_CLAUSE.length + 2 > 2000) return prompt;
  return `${/[.!?"”]$/.test(prompt) ? prompt : `${prompt}.`} ${QUALITY_CLAUSE}`;
}

async function composeParts(organizationId: string, meta: PromptMeta): Promise<string> {
  const f = await promptFacts(organizationId, meta);
  const covered = new Set<string>(f.template?.slots ?? []);
  let templateText = f.template?.text ?? "";
  // A recipe that places the person's words would have them cut if it ran long: then the words go at the end instead.
  if (f.template && covered.has("idea") && templateText.length > 1400) {
    covered.delete("idea");
    templateText = fillRecipe(f.template.raw, { ...f.template.values, idea: "" });
  }
  const parts: string[] = [];
  if (templateText) parts.push(templateText);
  if (f.brand && !covered.has("brand")) {
    const b = f.brand;
    parts.push(
      `Brand ${b.name}${b.slogan ? `, “${b.slogan}”` : ""}${b.voice ? `. Tone: ${bare(b.voice)}` : ""}${b.colours ? `. Brand colours: ${bare(b.colours)}` : ""}${b.visualStyle ? `. Visual style: ${bare(b.visualStyle)}` : ""}${b.donts ? `. Avoid: ${bare(b.donts)}` : ""}.`,
    );
  }
  if (f.product && !covered.has("product") && !covered.has("product_details")) {
    const p = f.product;
    parts.push(`Product ${p.name}${p.description ? `: ${bare(p.description).slice(0, 300)}` : ""}${p.details ? ` (${p.details})` : ""}.`);
  }
  if (!covered.has("character")) for (const c of f.characters) parts.push(`Character ${c.name}${c.description ? `: ${bare(c.description)}` : ""}.`);
  const choices = choicePhrases(meta.choices, MODES[meta.mode].media);
  if (choices.length) parts.push(`${choices.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()));
  // A video made from an approved script follows it scene by scene, in the chosen language.
  const script = meta.script && MODES[meta.mode].media === "VIDEO" ? scriptToPrompt(meta.script, languageOf(meta.choices?.language)?.label) : null;
  const own = script ?? (covered.has("idea") ? "" : meta.prompt.trim());
  if (parts.length === 0) return own;
  if (!own) return parts.join(" ").slice(0, 2000).trim();
  const room = Math.max(0, 2000 - own.length - 1);
  const all = parts.join(" ");
  // Trimmed context ends at a full sentence, never mid-word.
  let context = all.length <= room ? all : all.slice(0, room);
  if (context.length < all.length) {
    const stop = context.lastIndexOf(". ");
    context = stop > 0 ? context.slice(0, stop + 1) : "";
  }
  context = context.trim();
  return context ? `${context} ${own}` : own;
}
