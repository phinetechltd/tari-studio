import "server-only";

import { db } from "@/lib/db";

import { MAX_BRAND_ATTACHMENTS } from "./brand-profile";
import { MAX_CHARACTER_IMAGES } from "./characters";
import { enqueue } from "./jobs";
import { copyStored } from "./storage";
import { MAX_TEMPLATE_IMAGES } from "./templates";

/**
 * When a picture made for a character or a template finishes (src/server/ai-pictures.ts),
 * it is copied into that character's or template's pictures. A story's theme picture starts the
 * scene pictures that wait for it. Runs once, from the
 * worker step that marks the asset READY; a full character or template keeps the
 * result in the media library instead.
 */
export async function attachGeneratedPicture(assetId: string): Promise<"character" | "template" | "brand" | "story" | null> {
  const asset = await db.generatedAsset.findUnique({
    where: { id: assetId },
    select: { id: true, organizationId: true, status: true, mediaType: true, storageKey: true, metadata: true },
  });
  // attachTo is written by the server after the editor's access check (src/server/ai-pictures.ts).
  const target = (asset?.metadata as { attachTo?: { kind?: string; id?: string; platform?: boolean } } | null)?.attachTo;
  if (!asset || asset.status !== "READY" || asset.mediaType !== "IMAGE" || !asset.storageKey || !target?.id) return null;

  if (target.kind === "story") {
    // A story's theme picture: the scenes waiting for it are drawn from it now (src/server/stories.ts).
    await enqueue("story.after-theme", { assetId: asset.id }, { organizationId: asset.organizationId, dedupeKey: `story.after-theme:${asset.id}`, maxAttempts: 3 });
    return "story";
  }
  if (target.kind === "character") {
    const c = await db.character.findFirst({ where: { id: target.id, organizationId: asset.organizationId }, include: { images: { select: { assetId: true } } } });
    if (!c || c.images.some((i) => i.assetId === asset.id) || c.images.length >= MAX_CHARACTER_IMAGES) return null;
    const saved = await copyStored(asset.storageKey, `characters/${asset.organizationId}/${c.id}/ai-${asset.id}`);
    await db.characterImage.create({ data: { characterId: c.id, storageKey: saved.key, mimeType: saved.mimeType, fileSizeBytes: saved.bytes, sortOrder: c.images.length, assetId: asset.id } });
    return "character";
  }
  if (target.kind === "brand") {
    // Kept with the brand's pictures (Brand → Pictures), labelled as made with AI; a full brand keeps it in the media library.
    const b = await db.brand.findFirst({ where: { id: target.id, organizationId: asset.organizationId }, include: { attachments: { select: { storageKey: true } } } });
    const stem = `brands/${asset.organizationId}/${target.id}/files/ai-${asset.id}`;
    if (!b || b.attachments.some((a) => a.storageKey.startsWith(stem)) || b.attachments.length >= MAX_BRAND_ATTACHMENTS) return null;
    const saved = await copyStored(asset.storageKey, stem);
    await db.brandAttachment.create({
      data: { brandId: b.id, organizationId: asset.organizationId, kind: "IMAGE", label: "Made with AI", fileName: `ai-${asset.id}${saved.key.slice(saved.key.lastIndexOf("."))}`, storageKey: saved.key, mimeType: saved.mimeType, fileSizeBytes: saved.bytes, sortOrder: b.attachments.length },
    });
    return "brand";
  }
  if (target.kind === "template") {
    // An organisation's own template, or a platform template a platform admin asked for.
    const t = await db.template.findFirst({
      where: { id: target.id, organizationId: target.platform ? null : asset.organizationId },
      include: { images: { select: { sourceExternalId: true } } },
    });
    const marker = `asset:${asset.id}`;
    if (!t || t.images.some((i) => i.sourceExternalId === marker) || t.images.length >= MAX_TEMPLATE_IMAGES) return null;
    const saved = await copyStored(asset.storageKey, `templates/${t.id}/ai-${asset.id}`);
    await db.templateImage.create({
      data: { templateId: t.id, storageKey: saved.key, mimeType: saved.mimeType, fileSizeBytes: saved.bytes, sortOrder: t.images.length, caption: "Made with AI", sourceExternalId: marker, sourceOwned: true },
    });
    return "template";
  }
  return null;
}
