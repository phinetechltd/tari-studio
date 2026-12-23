import "server-only";

import { readFile } from "node:fs/promises";

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";

import { PRODUCT_NAME } from "@/lib/brand";
import { pdfSafe, wrapText } from "@/lib/storybook";
import type { ComicPanel, ComicPlan, StoryboardPlan } from "@/lib/storybook-editions";

import { resolveKey } from "./storage";

/**
 * Draws the storybook's editions (src/lib/storybook-editions.ts) as A4 PDFs: the realistic
 * storyboard and the comic. Pictures are cropped to each frame, so any scene picture fills its
 * panel; a scene not drawn yet shows what will be there instead.
 */

const A4 = { width: 595.28, height: 841.89 };

interface Fonts {
  serif: PDFFont;
  serifBold: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
}

/** A picture cropped to fill a frame of this shape (width ÷ height), as a JPEG. */
async function framed(doc: PDFDocument, key: string | null, aspect: number, cache: Map<string, PDFImage | null>): Promise<PDFImage | null> {
  if (!key) return null;
  const id = `${key}@${aspect.toFixed(3)}`;
  if (cache.has(id)) return cache.get(id) ?? null;
  let img: PDFImage | null = null;
  try {
    const { default: sharp } = await import("sharp");
    const width = 1400;
    const out = await sharp(await readFile(resolveKey(key)))
      .rotate()
      .resize({ width, height: Math.round(width / aspect), fit: "cover", position: "attention" })
      .jpeg({ quality: 82 })
      .toBuffer();
    img = await doc.embedJpg(out);
  } catch {
    img = null; // a missing picture leaves its frame showing the scene in words, never fails the book
  }
  cache.set(id, img);
  return img;
}

async function fontsOf(doc: PDFDocument): Promise<Fonts> {
  return {
    serif: await doc.embedFont(StandardFonts.TimesRoman),
    serifBold: await doc.embedFont(StandardFonts.TimesRomanBold),
    sans: await doc.embedFont(StandardFonts.Helvetica),
    sansBold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
}

/** Wrapped lines drawn from the top (`top` is the first line's top); returns the y below them. */
function lines(page: PDFPage, text: string, o: { x: number; top: number; width: number; font: PDFFont; size: number; color: RGB; leading?: number; align?: "left" | "center"; max?: number }): number {
  const lead = o.leading ?? o.size * 1.3;
  let all = wrapText(pdfSafe(text), o.width, (s) => o.font.widthOfTextAtSize(s, o.size));
  if (o.max && all.length > o.max) all = [...all.slice(0, o.max - 1), `${all[o.max - 1]!.replace(/\s*\S*$/, "")}…`];
  let y = o.top;
  for (const l of all) {
    const w = o.font.widthOfTextAtSize(l, o.size);
    page.drawText(l, { x: o.align === "center" ? o.x + (o.width - w) / 2 : o.x, y: y - o.size, size: o.size, font: o.font, color: o.color });
    y -= lead;
  }
  return y;
}

/** Letter-spaced capitals, centred on `cx`. */
function spaced(page: PDFPage, text: string, cx: number, y: number, font: PDFFont, size: number, color: RGB, gap = 1.6) {
  const t = pdfSafe(text);
  const w = [...t].reduce((n, ch) => n + font.widthOfTextAtSize(ch, size) + gap, -gap);
  let x = cx - w / 2;
  for (const ch of t) {
    page.drawText(ch, { x, y, size, font, color });
    x += font.widthOfTextAtSize(ch, size) + gap;
  }
}

// ── the realistic storyboard ────────────────────────────────────────────

const SB = {
  margin: 52,
  dark: rgb(0.11, 0.1, 0.09),
  paper: rgb(0.988, 0.98, 0.965),
  ink: rgb(0.13, 0.12, 0.11),
  muted: rgb(0.45, 0.42, 0.38),
  accent: rgb(0.55, 0.32, 0.08),
  gold: rgb(0.96, 0.78, 0.42),
  rule: rgb(0.85, 0.8, 0.72),
  tableHead: rgb(0.95, 0.93, 0.89),
};

export async function renderStoryboard(plan: StoryboardPlan): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${plan.opening.title} — realistic visual edition`));
  doc.setCreator(PRODUCT_NAME);
  const f = await fontsOf(doc);
  const cache = new Map<string, PDFImage | null>();
  const W = A4.width;
  const inner = W - SB.margin * 2;

  // Cover: the lead picture in a gold frame on a dark page, the title over its foot.
  const cover = doc.addPage([A4.width, A4.height]);
  cover.drawRectangle({ x: 0, y: 0, width: W, height: A4.height, color: SB.dark });
  const frame = { x: 49, y: 98, w: W - 98, h: 663 };
  const pic = await framed(doc, plan.cover.pictureKey, frame.w / frame.h, cache);
  if (pic) {
    cover.drawImage(pic, { x: frame.x, y: frame.y, width: frame.w, height: frame.h });
    cover.drawRectangle({ x: frame.x, y: frame.y, width: frame.w, height: 210, color: rgb(0, 0, 0), opacity: 0.55 });
  }
  cover.drawRectangle({ x: frame.x, y: frame.y, width: frame.w, height: frame.h, borderColor: SB.gold, borderWidth: 1, opacity: 0 });
  const titleTop = pic ? frame.y + 180 : A4.height / 2 + 60;
  const after = lines(cover, plan.cover.title.toUpperCase(), { x: frame.x + 24, top: titleTop, width: frame.w - 48, font: f.serifBold, size: 34, color: SB.gold, leading: 38, align: "center", max: 3 });
  if (plan.cover.tagline) lines(cover, `“${plan.cover.tagline}”`, { x: frame.x + 30, top: after - 6, width: frame.w - 60, font: f.serif, size: 12, color: rgb(0.95, 0.92, 0.86), align: "center", max: 2 });
  spaced(cover, plan.cover.kicker, W / 2, 70, f.sans, 7.5, SB.gold, 1.4);

  // The pages: the opening, then two scenes to a page.
  let page = doc.addPage([A4.width, A4.height]);
  page.drawRectangle({ x: 0, y: 0, width: W, height: A4.height, color: SB.paper });
  let y = A4.height - 58;
  const bottom = 70;
  const fresh = () => {
    page = doc.addPage([A4.width, A4.height]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: A4.height, color: SB.paper });
    y = A4.height - 58;
  };

  // Opening: title, rule, summary, the production table.
  y = lines(page, plan.opening.title, { x: SB.margin, top: y, width: inner, font: f.serifBold, size: 19, color: SB.ink, max: 2 });
  page.drawLine({ start: { x: SB.margin, y: y + 2 }, end: { x: W - SB.margin, y: y + 2 }, thickness: 0.8, color: SB.accent });
  y = lines(page, plan.opening.summary, { x: SB.margin, top: y - 10, width: inner, font: f.serif, size: 10.5, color: SB.ink, leading: 14, max: 8 });
  const cols = [0.28, 0.44, 0.28].map((p) => p * inner);
  const top = y - 8;
  page.drawRectangle({ x: SB.margin, y: top - 16, width: inner, height: 16, color: SB.tableHead });
  let x = SB.margin;
  const cellBottoms: number[] = [];
  plan.opening.table.forEach(([label, value], i) => {
    page.drawText(pdfSafe(label), { x: x + 6, y: top - 11, size: 7.5, font: f.sansBold, color: SB.ink });
    cellBottoms.push(lines(page, value, { x: x + 6, top: top - 22, width: cols[i]! - 12, font: f.serif, size: 8.5, color: SB.ink, leading: 11, max: 4 }));
    x += cols[i]!;
  });
  const tableBottom = Math.min(...cellBottoms) - 4;
  page.drawRectangle({ x: SB.margin, y: tableBottom, width: inner, height: top - tableBottom, borderColor: SB.rule, borderWidth: 0.6, opacity: 0 });
  y = tableBottom - 20;

  const picH = inner * (9 / 16);
  for (const s of plan.scenes) {
    const textLines = wrapText(pdfSafe(`${s.label}: ${s.text}`), inner, (t) => f.serif.widthOfTextAtSize(t, 8.5)).length;
    const blockH = 18 + picH + 10 + Math.min(textLines, 4) * 11 + 18;
    if (y - blockH < bottom) fresh();
    page.drawText(pdfSafe(s.heading), { x: SB.margin, y: y - 9, size: 9, font: f.sansBold, color: SB.accent });
    y -= 18;
    const img = await framed(doc, s.pictureKey, 16 / 9, cache);
    if (img) page.drawImage(img, { x: SB.margin, y: y - picH, width: inner, height: picH });
    else {
      page.drawRectangle({ x: SB.margin, y: y - picH, width: inner, height: picH, color: rgb(0.93, 0.91, 0.87) });
      lines(page, "This scene's picture is not drawn yet.", { x: SB.margin + 30, top: y - picH / 2 + 10, width: inner - 60, font: f.sansBold, size: 9, color: SB.muted, align: "center" });
    }
    y -= picH + 10;
    // "Place: what happens", the place in the accent colour.
    const label = `${pdfSafe(s.label)}: `;
    const lw = f.serifBold.widthOfTextAtSize(label, 8.5) + 2;
    page.drawText(label, { x: SB.margin, y: y - 8.5, size: 8.5, font: f.serifBold, color: SB.accent });
    // The first line continues after the label; the rest wrap at the margin.
    const first = wrapText(pdfSafe(s.text), inner - lw, (t) => f.serif.widthOfTextAtSize(t, 8.5))[0] ?? "";
    page.drawText(first, { x: SB.margin + lw, y: y - 8.5, size: 8.5, font: f.serif, color: SB.ink });
    const remaining = pdfSafe(s.text).slice(first.length).trim();
    let ty = y - 11;
    if (remaining) ty = lines(page, remaining, { x: SB.margin, top: ty, width: inner, font: f.serif, size: 8.5, color: SB.ink, leading: 11, max: 3 });
    page.drawLine({ start: { x: SB.margin, y: ty - 6 }, end: { x: W - SB.margin, y: ty - 6 }, thickness: 0.4, color: SB.rule });
    y = ty - 20;
  }

  // Footers: the title and edition, and the page.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    if (i === 0) return;
    p.drawLine({ start: { x: SB.margin, y: 46 }, end: { x: W - SB.margin, y: 46 }, thickness: 0.4, color: SB.rule });
    p.drawText(pdfSafe(plan.footer), { x: SB.margin, y: 34, size: 7, font: f.sans, color: SB.muted });
    const n = `Page ${i} of ${pages.length - 1}`;
    p.drawText(n, { x: W - SB.margin - f.sans.widthOfTextAtSize(n, 7), y: 34, size: 7, font: f.sans, color: SB.muted });
  });
  return doc.save();
}

// ── the comic ───────────────────────────────────────────────────────────

const CO = {
  margin: 30,
  paper: rgb(0.98, 0.95, 0.88),
  ink: rgb(0.08, 0.08, 0.08),
  white: rgb(1, 1, 1),
  caption: rgb(0.99, 0.97, 0.9),
  narration: rgb(1, 0.92, 0.6),
  title: rgb(1, 0.72, 0.2),
  empty: rgb(0.88, 0.85, 0.78),
};

function comicPage(doc: PDFDocument): PDFPage {
  const p = doc.addPage([A4.width, A4.height]);
  p.drawRectangle({ x: 0, y: 0, width: A4.width, height: A4.height, color: CO.paper });
  return p;
}

/** A boxed caption: capitals in a bordered box, at the given top-left. */
function captionBox(page: PDFPage, text: string, x: number, top: number, maxW: number, f: Fonts, fill = CO.caption) {
  const size = 7.5;
  const ls = wrapText(pdfSafe(text), maxW - 12, (s) => f.sansBold.widthOfTextAtSize(s, size)).slice(0, 3);
  const w = Math.min(maxW, Math.max(...ls.map((l) => f.sansBold.widthOfTextAtSize(l, size))) + 12);
  const h = ls.length * 10 + 8;
  page.drawRectangle({ x, y: top - h, width: w, height: h, color: fill, borderColor: CO.ink, borderWidth: 1.2 });
  ls.forEach((l, i) => page.drawText(l, { x: x + 6, y: top - 12 - i * 10, size, font: f.sansBold, color: CO.ink }));
}

/** A speech bubble centred on (cx, cy), its tail pointing down toward the scene. */
function bubble(page: PDFPage, text: string, cx: number, cy: number, f: Fonts, tailToLeft: boolean) {
  const size = 7.8;
  const width = 128;
  const ls = wrapText(pdfSafe(text), width, (s) => f.sansBold.widthOfTextAtSize(s, size)).slice(0, 5);
  const tw = Math.max(...ls.map((l) => f.sansBold.widthOfTextAtSize(l, size)));
  const rx = tw / 2 + 16;
  const ry = (ls.length * 9.5) / 2 + 11;
  // The tail first, so the bubble's border covers where they meet.
  const bx = cx + (tailToLeft ? -rx * 0.35 : rx * 0.35);
  const tip = { x: bx + (tailToLeft ? -14 : 14), y: cy - ry - 16 };
  const by = cy - ry * 0.75;
  // SVG paths run downward from their origin (bx, by).
  page.drawSvgPath(`M -7 0 L ${tip.x - bx} ${by - tip.y} L 7 0 Z`, { x: bx, y: by, color: CO.white, borderColor: CO.ink, borderWidth: 1.1 });
  page.drawEllipse({ x: cx, y: cy, xScale: rx, yScale: ry, color: CO.white, borderColor: CO.ink, borderWidth: 1.1 });
  ls.forEach((l, i) => {
    const w = f.sansBold.widthOfTextAtSize(l, size);
    page.drawText(l, { x: cx - w / 2, y: cy + (ls.length * 9.5) / 2 - 8 - i * 9.5, size, font: f.sansBold, color: CO.ink });
  });
  return { rx, ry };
}

async function drawPanel(doc: PDFDocument, page: PDFPage, p: ComicPanel, box: { x: number; y: number; w: number; h: number }, f: Fonts, cache: Map<string, PDFImage | null>) {
  const img = await framed(doc, p.pictureKey, box.w / box.h, cache);
  if (img) page.drawImage(img, { x: box.x, y: box.y, width: box.w, height: box.h });
  else {
    page.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, color: CO.empty });
    // Below the bubbles (which sit in the panel's top half), above any narration box.
    lines(page, p.fallback, { x: box.x + 40, top: box.y + box.h * 0.42, width: box.w - 80, font: f.sans, size: 9, color: CO.ink, align: "center", max: 5 });
  }
  page.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: CO.ink, borderWidth: 2.2, opacity: 0 });
  const top = box.y + box.h;
  if (p.caption) captionBox(page, p.caption, box.x + 10, top - 10, box.w * 0.45, f);
  // Bubbles in speaking order: top right, then left, then lower right, kept inside the panel.
  const spots = [
    { cx: box.x + box.w * 0.74, cy: top - 48, left: true },
    { cx: box.x + box.w * 0.28, cy: top - (p.caption ? 92 : 52), left: false },
    { cx: box.x + box.w * 0.72, cy: top - 128, left: true },
  ];
  p.bubbles.forEach((b, i) => {
    const s = spots[i];
    if (s) bubble(page, b.text, s.cx, s.cy, f, s.left);
  });
  if (p.narration) {
    const size = 7.5;
    const ls = wrapText(pdfSafe(p.narration), box.w * 0.6 - 12, (t) => f.sansBold.widthOfTextAtSize(t, size)).slice(0, 4);
    const h = ls.length * 10 + 8;
    captionBox(page, p.narration, box.x + 10, box.y + h + 10, box.w * 0.6, f, CO.narration);
  }
}

function comicHeader(page: PDFPage, text: string, n: number, f: Fonts) {
  page.drawText(pdfSafe(text).slice(0, 70), { x: CO.margin, y: A4.height - 40, size: 12, font: f.sansBold, color: CO.ink });
  const label = `PAGE ${n}`;
  page.drawText(label, { x: A4.width - CO.margin - f.sans.widthOfTextAtSize(label, 8), y: A4.height - 39, size: 8, font: f.sans, color: CO.ink });
}

export async function renderComic(plan: ComicPlan): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`${plan.cover.title} — comic edition`));
  doc.setCreator(PRODUCT_NAME);
  const f = await fontsOf(doc);
  const cache = new Map<string, PDFImage | null>();
  const W = A4.width;
  const H = A4.height;
  const inner = W - CO.margin * 2;

  // Cover: the lead picture across the page, the kicker on top, the title in a band at the foot.
  const cover = doc.addPage([W, H]);
  const art = await framed(doc, plan.cover.pictureKey, W / H, cache);
  if (art) cover.drawImage(art, { x: 0, y: 0, width: W, height: H });
  else cover.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(0.35, 0.12, 0.08) });
  cover.drawRectangle({ x: 0, y: H - 70, width: W, height: 70, color: rgb(0, 0, 0), opacity: 0.45 });
  spaced(cover, plan.cover.kicker, W / 2, H - 45, f.sansBold, 15, rgb(1, 0.93, 0.8), 1.2);
  cover.drawRectangle({ x: 0, y: 0, width: W, height: 190, color: rgb(0, 0, 0), opacity: 0.55 });
  lines(cover, plan.cover.title, { x: 30, top: 160, width: W - 60, font: f.sansBold, size: 38, color: CO.title, leading: 42, align: "center", max: 3 });

  let n = 2;
  // Meet the cast: a portrait panel each, "NAME — ROLE" on it, and where they are heading.
  if (plan.cast.length) {
    const page = comicPage(doc);
    comicHeader(page, "MEET THE CAST", n++, f);
    const cols = plan.cast.length > 6 ? 4 : 3;
    const rows = Math.ceil(plan.cast.length / cols);
    const gap = 12;
    const w = (inner - gap * (cols - 1)) / cols;
    const textH = 30;
    const h = Math.min(w * (4 / 3), (H - 70 - 50 - rows * (textH + gap)) / rows);
    for (let i = 0; i < plan.cast.length; i++) {
      const c = plan.cast[i]!;
      const x = CO.margin + (i % cols) * (w + gap);
      const top = H - 62 - Math.floor(i / cols) * (h + textH + gap);
      const img = await framed(doc, c.pictureKey, w / h, cache);
      if (img) page.drawImage(img, { x, y: top - h, width: w, height: h });
      else {
        page.drawRectangle({ x, y: top - h, width: w, height: h, color: CO.empty });
        const initial = pdfSafe(c.label.charAt(0));
        page.drawText(initial, { x: x + w / 2 - f.sansBold.widthOfTextAtSize(initial, 60) / 2, y: top - h / 2 - 20, size: 60, font: f.sansBold, color: rgb(0.7, 0.62, 0.5) });
      }
      page.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: CO.ink, borderWidth: 2, opacity: 0 });
      captionBox(page, c.label, x + 6, top - 6, w - 12, f);
      lines(page, c.line, { x, top: top - h - 5, width: w, font: f.sans, size: 7, color: CO.ink, leading: 8.6, max: 3 });
    }
  }

  // Chapters: two panels to a page, each under its own heading.
  const panelH = (H - 70 - 40 - 2 * 22 - 14) / 2;
  for (let i = 0; i < plan.chapters.length; i += 2) {
    const page = comicPage(doc);
    const pair = plan.chapters.slice(i, i + 2);
    comicHeader(page, pair[0]!.heading, n++, f);
    let top = H - 52;
    for (const [k, p] of pair.entries()) {
      if (k === 1) {
        page.drawText(pdfSafe(p.heading).slice(0, 80), { x: CO.margin, y: top - 12, size: 10, font: f.sansBold, color: CO.ink });
        top -= 18;
      }
      await drawPanel(doc, page, p, { x: CO.margin, y: top - panelH, w: inner, h: panelH }, f, cache);
      top -= panelH + 14;
    }
  }

  // The close: where it lands, the tagline, and who made it.
  const end = comicPage(doc);
  comicHeader(end, plan.ending.heading, n, f);
  let y = lines(end, plan.ending.text, { x: CO.margin + 20, top: H / 2 + 120, width: inner - 40, font: f.sansBold, size: 14, color: CO.ink, leading: 19, align: "center", max: 10 });
  if (plan.ending.tagline) y = lines(end, `“${plan.ending.tagline}”`, { x: CO.margin + 20, top: y - 24, width: inner - 40, font: f.serifBold, size: 18, color: rgb(0.6, 0.3, 0.05), align: "center", max: 3 });
  lines(end, `${plan.ending.by} • made with ${PRODUCT_NAME}`, { x: CO.margin, top: 70, width: inner, font: f.sans, size: 8, color: CO.ink, align: "center" });
  return doc.save();
}
