"use client";

/**
 * Where in the app the person is, described for the assistant. The panel and
 * the floating drawer send this with every message, so the assistant reads the
 * question with the screen in mind — the person never has to explain where
 * they are.
 */

export interface PageContext {
  path: string;
  name?: string;
  detail?: string;
}

const KNOWN: Record<string, { name: string; detail: string }> = {
  "/app": { name: "the Home dashboard", detail: "the team's overview: recent posts, orders and quick links" },
  "/content": { name: "the Studio", detail: "making images and videos from prompts, with brands, products, characters and templates as context; finished renders show here with Improve and Derive" },
  "/content/assets": { name: "the media library", detail: "every generated image and video the team keeps" },
  "/app/assistant": { name: "the Assistant page", detail: "this chat" },
  "/app/social": { name: "Social", detail: "connecting Facebook Pages, Instagram and TikTok accounts, and composing, scheduling and publishing posts" },
  "/app/social/new": { name: "Connect accounts", detail: "connecting a new social media account" },
  "/app/inbox": { name: "the Inbox", detail: "WhatsApp conversations and replies" },
  "/app/automations": { name: "Automations", detail: "rules that reply to messages and notify the team automatically" },
  "/app/autopilot": { name: "Autopilot", detail: "hands-free content generation: it drafts posts a person approves" },
  "/app/autopilot/new": { name: "New Autopilot", detail: "setting up a hands-free content automation" },
  "/app/campaigns": { name: "Campaigns", detail: "campaigns with tracked links and their performance" },
  "/app/campaigns/new": { name: "New campaign", detail: "creating a campaign: name, goal, brand, channel, budget and dates" },
  "/app/leads": { name: "Leads", detail: "the leads CRM" },
  "/app/brands": { name: "Brands", detail: "the team's client brands (name, slogan, voice, colours)" },
  "/app/brands/new": { name: "New brand", detail: "creating a brand" },
  "/app/characters": { name: "Characters", detail: "the team's brand characters and mascots" },
  "/app/characters/new": { name: "New character", detail: "creating a character" },
  "/app/products": { name: "Products", detail: "the team's products with prices, stock and pictures" },
  "/app/products/new": { name: "New product", detail: "adding a product: name, price, description, details and pictures; AI drafts fields from a chosen picture" },
  "/app/templates": { name: "Templates", detail: "content templates that shape what the Studio makes" },
  "/app/templates/new": { name: "New template", detail: "creating a template, including from Pinterest pins" },
  "/app/orders": { name: "Orders", detail: "orders" },
  "/app/content": { name: "Content tasks", detail: "the Kanban task board for content work" },
  "/app/team": { name: "Team", detail: "the team's members, roles and permissions" },
  "/app/teams": { name: "My teams", detail: "every team the person belongs to" },
  "/settings": { name: "Settings", detail: "the deployment's provider status, the agency's own social media app, modules and plan limits" },
  "/billing": { name: "Billing", detail: "plans, credit top-ups and payments" },
  "/account": { name: "Profile", detail: "the person's own profile and notification settings" },
  "/security": { name: "Security", detail: "password, two-factor sign-in and connected accounts" },
  "/setup": { name: "Get started", detail: "the setup checklist" },
};

/** Describes the screen the browser is on right now. */
export function describePage(): PageContext {
  if (typeof window === "undefined") return { path: "" };
  const path = window.location.pathname;
  const base = path.replace(/\/+$/, "") || "/";
  const exact = KNOWN[base];
  if (exact) return { path: base, name: exact.name, detail: exact.detail };
  // A detail page (/app/products/[id]): describe the section it belongs to.
  const parent = base.replace(/\/[^/]+$/, "");
  const section = KNOWN[parent];
  if (section) return { path: base, name: `${section.name} — a detail page`, detail: `${section.detail}. The person is looking at one item.` };
  return { path: base };
}
