import "server-only";

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import type { PictureStyle } from "@/lib/narrative";

import { resolveKey } from "./storage";
import type { StoredAttachment } from "./studio-attachments";

/**
 * The pictures that show each story picture style, sent with every scene picture and portrait so the
 * model draws in that style, not only reads about it. They are cut from VR Labs Africa's "The Curse
 * of the Forgotten City" (assets/story-styles/): the realistic edition's stills for film, panels of
 * the comic edition (no captions or bubbles) for comic. Copied once into storage, where the
 * providers' uploads read from.
 */
const FILES: Record<PictureStyle, string[]> = {
  film: ["film-1.jpg", "film-2.jpg"],
  comic: ["comic-1.jpg", "comic-2.jpg", "comic-3.jpg"],
};

export async function styleReferences(style: PictureStyle): Promise<StoredAttachment[]> {
  const out: StoredAttachment[] = [];
  for (const name of FILES[style]) {
    const key = `platform/story-styles/${name}`;
    const target = resolveKey(key);
    try {
      await stat(target);
    } catch {
      try {
        const bytes = await readFile(path.join(process.cwd(), "assets", "story-styles", name));
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, bytes);
      } catch {
        continue; // a missing bundled picture leaves the words to carry the style
      }
    }
    out.push({ key, mimeType: "image/jpeg", kind: "IMAGE", role: "style" });
  }
  return out;
}
