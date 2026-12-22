import type { ReactNode } from "react";

import { activeMemberships } from "@/lib/auth";
import { db } from "@/lib/db";
import { can, type Permission, type Principal } from "@/lib/rbac";
import { getAssistantConfig, tierFor } from "@/server/assistant-config";
import { listThreads } from "@/server/assistant";
import { wallet } from "@/server/credits";

import { HintProvider } from "./hints/hint";
import { ConsoleFrame } from "./sidebar";

/**
 * The console's navigation, grouped the way the work flows: make things, get
 * them seen, talk to the people who respond, run the business. Items a
 * principal cannot use (role or licence) are not shown at all.
 */

export type NavIcon =
  | "home"
  | "studio"
  | "library"
  | "campaigns"
  | "social"
  | "inbox"
  | "leads"
  | "automations"
  | "autopilot"
  | "brands"
  | "catalogue"
  | "templates"
  | "teams"
  | "characters"
  | "orders"
  | "tasks"
  | "team"
  | "organisations"
  | "billing"
  | "settings"
  | "security"
  | "ai"
  | "bell"
  | "profile"
  | "blog"
  | "setup"
  | "story";

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  group: "Create" | "Publish" | "Manage" | "Platform" | "Account";
  permission?: Permission;
  scope: "tenant" | "platform" | "both";
  tag?: "NEW" | "HOT";
}

export const NAV: NavItem[] = [
  // What you make — the daily loop.
  { href: "/app", label: "Home", icon: "home", group: "Create", scope: "tenant" },
  { href: "/content", label: "Studio", icon: "studio", group: "Create", permission: "ai:generate", scope: "tenant", tag: "HOT" },
  { href: "/app/stories", label: "Stories", icon: "story", group: "Create", permission: "ai:generate", scope: "tenant", tag: "NEW" },
  { href: "/app/assistant", label: "Assistant", icon: "ai", group: "Create", permission: "assistant:use", scope: "tenant", tag: "NEW" },
  { href: "/content/assets", label: "Library", icon: "library", group: "Create", permission: "ai:generate", scope: "tenant" },
  // Where it goes out and gets answered.
  { href: "/app/social", label: "Social", icon: "social", group: "Publish", permission: "channel:read", scope: "tenant" },
  { href: "/app/inbox", label: "Inbox", icon: "inbox", group: "Publish", permission: "inbox:read", scope: "tenant", tag: "NEW" },
  { href: "/app/automations", label: "Automations", icon: "automations", group: "Publish", permission: "inbox:read", scope: "tenant", tag: "NEW" },
  { href: "/app/autopilot", label: "Autopilot", icon: "autopilot", group: "Publish", permission: "autopilot:read", scope: "tenant", tag: "NEW" },
  { href: "/app/campaigns", label: "Campaigns", icon: "campaigns", group: "Publish", permission: "campaign:read", scope: "tenant" },
  { href: "/app/leads", label: "Leads", icon: "leads", group: "Publish", permission: "lead:read", scope: "tenant" },
  // The business objects, alpha inside the group.
  { href: "/app/brands", label: "Brands", icon: "brands", group: "Manage", permission: "brand:read", scope: "tenant" },
  { href: "/app/characters", label: "Characters", icon: "characters", group: "Manage", permission: "character:read", scope: "tenant" },
  { href: "/app/content", label: "Content tasks", icon: "tasks", group: "Manage", permission: "content:read", scope: "tenant" },
  { href: "/app/orders", label: "Orders", icon: "orders", group: "Manage", permission: "order:read", scope: "tenant" },
  { href: "/app/products", label: "Products", icon: "catalogue", group: "Manage", permission: "product:read", scope: "tenant" },
  { href: "/app/templates", label: "Templates", icon: "templates", group: "Manage", permission: "template:read", scope: "tenant" },
  // Platform administration.
  { href: "/platform", label: "Organisations", icon: "organisations", group: "Platform", scope: "platform" },
  { href: "/platform/subscriptions", label: "Subscriptions", icon: "orders", group: "Platform", scope: "platform" },
  { href: "/platform/payments", label: "Payments", icon: "billing", group: "Platform", scope: "platform" },
  { href: "/platform/orders", label: "Custom orders", icon: "orders", group: "Platform", scope: "platform" },
  { href: "/platform/templates", label: "Templates", icon: "templates", group: "Platform", scope: "platform" },
  { href: "/platform/pricing", label: "Pricing", icon: "catalogue", group: "Platform", scope: "platform" },
  { href: "/platform/ai", label: "AI & credits", icon: "ai", group: "Platform", scope: "platform" },
  { href: "/platform/queue", label: "Tasks & schedules", icon: "automations", group: "Platform", scope: "platform" },
  { href: "/platform/assistant", label: "Assistant", icon: "ai", group: "Platform", scope: "platform" },
  { href: "/platform/notifications", label: "Notifications", icon: "bell", group: "Platform", scope: "platform" },
  { href: "/platform/blog", label: "Blog", icon: "blog", group: "Platform", scope: "platform" },
  { href: "/platform/marketing", label: "Marketing", icon: "campaigns", group: "Platform", scope: "platform", tag: "NEW" },
  // The person's own account.
  { href: "/app/teams", label: "My teams", icon: "teams", group: "Account", scope: "tenant" },
  { href: "/app/team", label: "Team", icon: "team", group: "Account", permission: "member:read", scope: "tenant" },
  { href: "/billing", label: "Plan & billing", icon: "billing", group: "Account", permission: "org:read", scope: "tenant" },
  { href: "/settings", label: "Settings", icon: "settings", group: "Account", scope: "both" },
  { href: "/settings/api-keys", label: "API & AI access", icon: "ai", group: "Account", permission: "org:read", scope: "tenant", tag: "NEW" },
  { href: "/account", label: "Profile", icon: "profile", group: "Account", scope: "both" },
  { href: "/security", label: "Security", icon: "security", group: "Account", scope: "both" },
  { href: "/setup", label: "Get started", icon: "setup", group: "Account", permission: "org:write", scope: "tenant" },
];

export async function ConsoleShell(props: { principal: Principal; userName: string; children: ReactNode }) {
  const { principal, children } = props;
  const platformMode = principal.organizationId === null;

  const [memberships, org, me, tokenBalance, unread] = await Promise.all([
    activeMemberships(principal.userId),
    principal.organizationId
      ? db.organization.findUnique({ where: { id: principal.organizationId }, select: { name: true } })
      : null,
    db.user.findUnique({ where: { id: principal.userId }, select: { isPlatformAdmin: true, hintsEnabled: true, dismissedHints: true } }),
    principal.organizationId && can(principal, "ai:generate") ? wallet(principal.organizationId) : null,
    db.notification.count({ where: { userId: principal.userId, organizationId: principal.organizationId, readAt: null } }),
  ]);

  const items = NAV.filter((n) => {
    if (n.scope === "platform" && !platformMode) return false;
    if (n.scope === "tenant" && platformMode) return false;
    return !n.permission || can(principal, n.permission);
  });

  // The floating assistant rides every screen for people who may use it. Its
  // settings and the person's threads load here, cached like every read.
  const canAssistant = !platformMode && can(principal, "assistant:use");
  const [assistantConfig, assistantTier, assistantThreads] = canAssistant && principal.organizationId
    ? await Promise.all([getAssistantConfig(), tierFor(principal.organizationId), listThreads(principal.organizationId, principal.userId)])
    : [null, null, []];

  return (
    <ConsoleFrame
      items={items}
      platformMode={platformMode}
      orgName={org?.name}
      principal={principal}
      userName={props.userName}
      isPlatformAdmin={me?.isPlatformAdmin ?? false}
      memberships={memberships}
      tokens={tokenBalance}
      unread={unread}
      canCreate={can(principal, "ai:generate")}
      canBuy={can(principal, "token:buy")}
      assistant={
        assistantConfig
          ? {
              name: assistantConfig.name,
              welcome: assistantConfig.welcome,
              tier: assistantTier?.tier === "paid" ? ("paid" as const) : ("free" as const),
              vision: assistantConfig[assistantTier?.tier === "paid" ? "paid" : "free"].vision,
              maxInputChars: assistantConfig.maxInputChars,
            }
          : null
      }
      assistantThreads={assistantThreads}
    >
      <HintProvider enabled={me?.hintsEnabled ?? true} dismissed={me?.dismissedHints ?? []}>
        {children}
      </HintProvider>
    </ConsoleFrame>
  );
}
