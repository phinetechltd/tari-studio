/**
 * Makes the installed app's icons from the brand mark (src/app/icon.png):
 * plain and maskable app icons, the small notification badge, and the icons on
 * the home-screen shortcuts. Run after the mark changes:
 *
 *   npx tsx --tsconfig scripts/tsconfig.json scripts/pwa-icons.tsx
 *
 * Writes to public/icons/. The files are committed; nothing runs at build time.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

import { Bell, Clapperboard, Images, Inbox, type LucideIcon } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";

const ROOT = path.resolve(__dirname, "..");
const MARK = path.join(ROOT, "src/app/icon.png");
const OUT = path.join(ROOT, "public/icons");
/** The app's dark background (manifest background_color). */
const BG = "#0f0805";
/** The warm accent the shortcut glyphs sit on. */
const ACCENT = "#f59e0b";

async function plain(size: number) {
  await sharp(MARK).resize(size, size).png().toFile(path.join(OUT, `icon-${size}.png`));
}

/** Maskable: the launcher may crop to a circle, so the mark sits inside the middle 60 %. */
async function maskable(size: number) {
  const inner = Math.round(size * 0.6);
  const mark = await sharp(MARK).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toFile(path.join(OUT, `maskable-${size}.png`));
}

/** Android draws the badge from its alpha only: a white silhouette of the mark. */
async function badge(size: number) {
  const alpha = await sharp(MARK).resize(size, size).extractChannel(3).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: "#ffffff" } })
    .joinChannel(alpha)
    .png()
    .toFile(path.join(OUT, `badge-${size}.png`));
}

async function shortcut(name: string, Icon: LucideIcon) {
  const size = 192;
  const glyph = renderToStaticMarkup(createElement(Icon, { size: 96, color: "#ffffff", strokeWidth: 2 }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <rect width="${size}" height="${size}" rx="44" fill="${BG}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="70" fill="${ACCENT}" fill-opacity="0.18"/>
    <g transform="translate(48 48)">${glyph}</g>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path.join(OUT, `shortcut-${name}.png`));
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  await Promise.all([plain(192), plain(512), maskable(192), maskable(512), badge(96)]);
  await Promise.all([shortcut("studio", Clapperboard), shortcut("library", Images), shortcut("inbox", Inbox), shortcut("alerts", Bell)]);
  console.log(`Icons written to ${path.relative(ROOT, OUT)}`);
}

void main();
