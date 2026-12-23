import "server-only";

import { readFile } from "node:fs/promises";

import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, PageBreak, Paragraph, TextRun } from "docx";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

import { ApiError } from "@/lib/api";
import { PRODUCT_NAME } from "@/lib/brand";
import { db } from "@/lib/db";
import { formatOf } from "@/lib/narrative";
import type { Principal } from "@/lib/rbac";
import { pdfSafe, storybookBlocks, storybookFileName, wrapText, type BookBlock } from "@/lib/storybook";
import { comicEdition, storyboardEdition, type Edition } from "@/lib/storybook-editions";
import { orgIdOf } from "@/lib/tenant";

import { resolveKey } from "./storage";
import { getStory } from "./stories";
import { renderComic, renderStoryboard } from "./storybook-editions";

/**
 * The storybook as a file to read, share or print before any video is made: a PDF, or a Word
 * document the team can edit. Both are drawn from the same blocks (src/lib/storybook.ts), with
 * each scene's finished picture on its page.
 */

export type BookFormat = "pdf" | "docx";

interface Picture {
  bytes: Uint8Array;
  kind: "jpg" | "png";
  width: number;
  height: number;
}

/** A stored picture as a JPEG no wider than 1400 px (smaller files, and both formats take it). */
async function loadPicture(key: string): Promise<Picture | null> {
  try {
    const raw = await readFile(resolveKey(key));
    const { default: sharp } = await import("sharp");
    const out = await sharp(raw).rotate().resize({ width: 1400, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
    return { bytes: new Uint8Array(out.data), kind: "jpg", width: out.info.width, height: out.info.height };
  } catch {
    return null; // a missing or unreadable picture leaves its page without it, never fails the book
  }
}

export async function storybookFile(principal: Principal, storyId: string, format: BookFormat, edition: Edition = "storyboard"): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string }> {
  const story = await getStory(principal, storyId);
  if (story.status !== "READY" || !story.book) throw new ApiError(409, "CONFLICT", "The storybook is not written yet. It can be downloaded once it is ready.");
  // The scenes' finished pictures, read from this organisation's own files only.
  const pictureIds = story.scenes.map((s) => (s.picture?.status === "READY" ? s.picture.id : null)).filter((x): x is string => Boolean(x));
  const rows = pictureIds.length ? await db.generatedAsset.findMany({ where: { id: { in: pictureIds }, organizationId: orgIdOf(principal) }, select: { id: true, storageKey: true } }) : [];
  const keyOf = new Map(rows.map((r) => [r.id, r.storageKey]));
  const f = formatOf(story.format);
  const sceneKeys = story.scenes.map((s) => ({ ...s, pictureKey: s.picture?.status === "READY" ? (keyOf.get(s.picture.id) ?? null) : null }));

  // The storyboard and comic editions are drawn from the scenes' pictures and the cast's portraits.
  if (format === "pdf" && edition !== "script") {
    const castIds = story.cast.map((c) => c.characterId).filter((x): x is string => Boolean(x));
    const portraits = castIds.length
      ? await db.characterImage.findMany({ where: { characterId: { in: castIds }, character: { organizationId: orgIdOf(principal) } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { characterId: true, storageKey: true } })
      : [];
    const portraitOf = new Map<string, string>();
    for (const p of portraits) if (!portraitOf.has(p.characterId)) portraitOf.set(p.characterId, p.storageKey);
    const book = story.book;
    const input = {
      title: story.title,
      book,
      scenes: sceneKeys,
      cast: story.cast.map((c) => ({ name: c.name, role: c.role, arc: book.characters[c.index]?.arc ?? "", pictureKey: c.characterId ? (portraitOf.get(c.characterId) ?? null) : null })),
      brandName: story.brand?.name ?? null,
      maker: PRODUCT_NAME,
    };
    const bytes = edition === "comic" ? await renderComic(comicEdition(input)) : await renderStoryboard(storyboardEdition(input));
    return { bytes, fileName: storybookFileName(`${story.title} ${edition === "comic" ? "comic" : "storyboard"}`, "pdf"), mimeType: "application/pdf" };
  }

  const blocks = storybookBlocks({
    title: story.title,
    book: story.book as Parameters<typeof storybookBlocks>[0]["book"],
    scenes: sceneKeys,
    brandName: story.brand?.name ?? null,
    formatLabel: f.label,
    aspectRatio: f.aspectRatio,
    totalSeconds: story.totalSeconds,
  });
  const pictures = new Map<string, Picture | null>();
  for (const b of blocks) if (b.type === "picture" && !pictures.has(b.ref)) pictures.set(b.ref, await loadPicture(b.ref));

  if (format === "pdf") {
    return { bytes: await renderPdf(blocks, pictures, story.title), fileName: storybookFileName(story.title, "pdf"), mimeType: "application/pdf" };
  }
  return {
    bytes: await renderDocx(blocks, pictures, story.title),
    fileName: storybookFileName(story.title, "docx"),
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
}

// ── PDF ──────────────────────────────────────────────────────────────────

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 56;
const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.38, 0.38, 0.42);
const ACCENT = rgb(0.85, 0.47, 0.05);

async function renderPdf(blocks: readonly BookBlock[], pictures: Map<string, Picture | null>, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(title));
  doc.setCreator(PRODUCT_NAME);
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  const embedded = new Map<string, PDFImage>();
  const maxWidth = A4.width - MARGIN * 2;
  let page: PDFPage = doc.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  let firstOnPage = true;

  const newPage = () => {
    page = doc.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
    firstOnPage = true;
  };
  const need = (h: number) => {
    if (y - h < MARGIN + 20) newPage();
  };
  const write = (text: string, font: PDFFont, size: number, color = INK, gapAfter = 6, indent = 0) => {
    const lines = wrapText(pdfSafe(text), maxWidth - indent, (s) => font.widthOfTextAtSize(s, size));
    for (const line of lines) {
      need(size * 1.35);
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color });
      y -= size * 1.35;
    }
    y -= gapAfter;
    firstOnPage = false;
  };

  for (const b of blocks) {
    switch (b.type) {
      case "pageBreak":
        if (!firstOnPage) newPage();
        break;
      case "title":
        if (firstOnPage) y -= 120;
        write(b.text, fonts.bold, 30, INK, 14);
        break;
      case "subtitle":
        write(b.text, fonts.italic, 13, ACCENT, 10);
        break;
      case "heading":
        need(60);
        if (!firstOnPage) y -= 10;
        write(b.text, fonts.bold, 18, INK, 8);
        break;
      case "subheading":
        need(40);
        write(b.text, fonts.bold, 12.5, INK, 3);
        break;
      case "paragraph":
        write(b.text, fonts.regular, 11, INK, 8);
        break;
      case "field": {
        const label = `${pdfSafe(b.label)}: `;
        const lw = fonts.bold.widthOfTextAtSize(label, 10.5);
        need(16);
        page.drawText(label, { x: MARGIN, y: y - 10.5, size: 10.5, font: fonts.bold, color: MUTED });
        // The value continues after the label, then wraps at the margin.
        const lines = wrapText(pdfSafe(b.text), maxWidth - lw, (s) => fonts.regular.widthOfTextAtSize(s, 10.5));
        lines.forEach((line, i) => {
          if (i > 0) need(14.5);
          page.drawText(line, { x: MARGIN + lw, y: y - 10.5, size: 10.5, font: fonts.regular, color: INK });
          y -= 14.5;
        });
        y -= 3;
        firstOnPage = false;
        break;
      }
      case "line":
        write(`${b.speaker}: “${b.text}”`, fonts.italic, 11, INK, 4, 14);
        break;
      case "picture": {
        const pic = pictures.get(b.ref);
        if (!pic) break;
        let img = embedded.get(b.ref);
        if (!img) {
          img = pic.kind === "jpg" ? await doc.embedJpg(pic.bytes) : await doc.embedPng(pic.bytes);
          embedded.set(b.ref, img);
        }
        // As wide as the text, at most 330 pt tall.
        const scale = Math.min(maxWidth / img.width, 330 / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        need(h + 12);
        page.drawImage(img, { x: MARGIN + (maxWidth - w) / 2, y: y - h, width: w, height: h });
        y -= h + 12;
        firstOnPage = false;
        break;
      }
    }
  }

  // Page numbers, and the title in the footer.
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    if (i === 0) return;
    const label = pdfSafe(`${title} · ${i + 1} of ${pages.length}`);
    const w = fonts.regular.widthOfTextAtSize(label, 8.5);
    p.drawText(label, { x: (A4.width - w) / 2, y: 28, size: 8.5, font: fonts.regular, color: MUTED });
  });
  return doc.save();
}

// ── Word ─────────────────────────────────────────────────────────────────

async function renderDocx(blocks: readonly BookBlock[], pictures: Map<string, Picture | null>, title: string): Promise<Uint8Array> {
  const children: Paragraph[] = [];
  let breakNext = false;
  const add = (p: Paragraph) => {
    children.push(p);
  };
  const para = (opts: ConstructorParameters<typeof Paragraph>[0] & object) => {
    const p = new Paragraph({ ...opts, pageBreakBefore: breakNext || undefined });
    breakNext = false;
    return p;
  };

  for (const b of blocks) {
    switch (b.type) {
      case "pageBreak":
        if (children.length) breakNext = true;
        break;
      case "title":
        add(para({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: b.text })] }));
        break;
      case "subtitle":
        add(para({ children: [new TextRun({ text: b.text, italics: true, color: "D97806", size: 26 })], spacing: { after: 160 } }));
        break;
      case "heading":
        add(para({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: b.text })], spacing: { before: 240, after: 120 } }));
        break;
      case "subheading":
        add(para({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: b.text })], spacing: { before: 160, after: 60 } }));
        break;
      case "paragraph":
        add(para({ children: [new TextRun({ text: b.text, size: 23 })], spacing: { after: 140 } }));
        break;
      case "field":
        add(para({ children: [new TextRun({ text: `${b.label}: `, bold: true, color: "5F5F6A", size: 22 }), new TextRun({ text: b.text, size: 22 })], spacing: { after: 60 } }));
        break;
      case "line":
        add(para({ indent: { left: 360 }, children: [new TextRun({ text: `${b.speaker}: `, bold: true, size: 22 }), new TextRun({ text: `“${b.text}”`, italics: true, size: 22 })], spacing: { after: 60 } }));
        break;
      case "picture": {
        const pic = pictures.get(b.ref);
        if (!pic) break;
        // About 15 cm wide at most, 11 cm tall at most (in pixels at 96 dpi).
        const scale = Math.min(560 / pic.width, 420 / pic.height, 1);
        add(
          para({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [new ImageRun({ type: pic.kind, data: pic.bytes, transformation: { width: Math.round(pic.width * scale), height: Math.round(pic.height * scale) }, altText: { name: b.caption, description: b.caption, title: b.caption } })],
          }),
        );
        break;
      }
    }
  }
  void PageBreak;
  const doc = new Document({ creator: PRODUCT_NAME, title, sections: [{ children }] });
  return new Uint8Array(await Packer.toBuffer(doc));
}
