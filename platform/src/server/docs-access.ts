import "server-only";

import { readSessionClaims } from "@/lib/auth";
import { db } from "@/lib/db";
import { DOC_GUIDES, type DocGuide } from "@/lib/docs";

/**
 * Who may read which guide. The user guide is public, except the guides for
 * platform admins: those (and their screenshots, served from private-docs/ by
 * /api/docs/shots) are shown only to a signed-in, active platform admin. Anyone
 * else gets the public list and a 404 for an admin guide, as if it did not exist.
 */

export async function viewerIsPlatformAdmin(): Promise<boolean> {
  const claims = await readSessionClaims().catch(() => null);
  if (!claims) return false;
  const user = await db.user.findUnique({ where: { id: claims.sub }, select: { isPlatformAdmin: true, status: true, tokenVersion: true } });
  return Boolean(user?.isPlatformAdmin && user.status === "ACTIVE" && user.tokenVersion === claims.tv);
}

export const isAdminGuide = (g: Pick<DocGuide, "audience">) => g.audience === "admin";

/** The guides this viewer may see. */
export async function visibleGuides(): Promise<DocGuide[]> {
  const admin = await viewerIsPlatformAdmin();
  return DOC_GUIDES.filter((g) => admin || !isAdminGuide(g));
}

/** A guide by slug, or null when it does not exist for this viewer. */
export async function guideFor(slug: string): Promise<DocGuide | null> {
  const guide = DOC_GUIDES.find((g) => g.slug === slug);
  if (!guide) return null;
  if (isAdminGuide(guide) && !(await viewerIsPlatformAdmin())) return null;
  return guide;
}
