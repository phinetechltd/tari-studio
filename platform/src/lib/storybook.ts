import type { StoryBook, StoryScene } from "./narrative";

/**
 * The storybook as a document: what a person reads (and downloads as PDF or Word) before any
 * video is made. Pure: it lays the story out as blocks; src/server/storybook-export.ts draws
 * the same blocks as a PDF and as a Word file, with each scene's picture where one is made.
 *
 *   cover          title, logline, tagline, who presents it
 *   the story      premise and theme, characters, the world, the conflict and its beats
 *   scene by scene one page each: picture, what is seen, the action, lines, narration,
 *                  on-screen words, camera, light, sound, length
 *   the ending     climax and resolution
 *   production     format, length, look, music, notes
 */

export type BookBlock =
  | { type: "title"; text: string }
  | { type: "subtitle"; text: string }
  | { type: "heading"; text: string }
  | { type: "subheading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "field"; label: string; text: string }
  | { type: "line"; speaker: string; text: string }
  | { type: "picture"; ref: string; caption: string }
  | { type: "pageBreak" };

export interface BookScene extends StoryScene {
  position: number;
  /** The scene's finished picture, when one is made (a storage key the exporter reads) */
  pictureKey?: string | null;
}

export interface BookInput {
  title: string;
  book: Pick<StoryBook, "title" | "logline" | "premise" | "theme" | "setting" | "characters" | "conflict" | "progression" | "climax" | "resolution" | "tagline" | "blueprint">;
  scenes: readonly BookScene[];
  brandName?: string | null;
  formatLabel: string;
  aspectRatio: string;
  totalSeconds: number;
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function fields(pairs: Array<[string, string | null | undefined]>): BookBlock[] {
  return pairs.filter(([, v]) => clean(v)).map(([label, v]) => ({ type: "field", label, text: clean(v) }));
}

/** The storybook's blocks, in reading order. */
export function storybookBlocks(input: BookInput): BookBlock[] {
  const b = input.book;
  const out: BookBlock[] = [];
  out.push({ type: "subtitle", text: input.brandName ? `${input.brandName} presents` : "A story" });
  out.push({ type: "title", text: clean(b.title) || clean(input.title) });
  if (clean(b.logline)) out.push({ type: "paragraph", text: clean(b.logline) });
  if (clean(b.tagline)) out.push({ type: "subtitle", text: `“${clean(b.tagline)}”` });
  out.push(...fields([["Format", `${input.formatLabel}, ${input.aspectRatio}`], ["Length", `${Math.round(input.totalSeconds)} seconds in ${input.scenes.length} scene${input.scenes.length === 1 ? "" : "s"}`]]));
  out.push({ type: "pageBreak" });

  out.push({ type: "heading", text: "The premise" });
  out.push({ type: "paragraph", text: clean(b.premise) });
  out.push(...fields([["Theme", b.theme]]));

  out.push({ type: "heading", text: "The characters" });
  for (const c of b.characters) {
    out.push({ type: "subheading", text: `${clean(c.name)}${clean(c.role) ? `, ${clean(c.role)}` : ""}` });
    out.push(...fields([["Wants", c.want], ["Flaw", c.flaw], ["Looks", c.look], ["Voice", c.voice], ["Arc", c.arc]]));
  }

  out.push({ type: "heading", text: "The world" });
  out.push(...fields([["Place", b.setting.place], ["Time", b.setting.time], ["World", b.setting.world]]));

  out.push({ type: "heading", text: "The conflict" });
  if (clean(b.conflict)) out.push({ type: "paragraph", text: clean(b.conflict) });
  for (const p of b.progression) out.push({ type: "field", label: clean(p.beat), text: clean(p.summary) });

  for (const s of input.scenes) {
    out.push({ type: "pageBreak" });
    out.push({ type: "heading", text: `Scene ${s.position}: ${clean(s.title)}` });
    out.push(...fields([["Beat", s.beat], ["Length", `${s.seconds} seconds`]]));
    if (s.pictureKey) out.push({ type: "picture", ref: s.pictureKey, caption: `Scene ${s.position}` });
    if (clean(s.summary)) out.push({ type: "paragraph", text: clean(s.summary) });
    out.push(...fields([["What we see", s.visual], ["Action", s.action]]));
    for (const d of s.dialogue) out.push({ type: "line", speaker: clean(d.speaker), text: clean(d.line) });
    out.push(
      ...fields([
        ["Narrator", s.narration],
        ["On screen", s.onScreenText.length ? s.onScreenText.map((t) => `“${clean(t)}”`).join(" · ") : null],
        ["Characters", s.characters.join(", ")],
        ["Camera", s.camera],
        ["Light", s.lighting],
        ["Sound", s.audio],
        ["Feeling", s.emotion],
        ["Then", s.transition],
      ]),
    );
  }

  out.push({ type: "pageBreak" });
  out.push({ type: "heading", text: "Climax and resolution" });
  out.push(...fields([["Climax", b.climax], ["Resolution", b.resolution]]));
  out.push({ type: "heading", text: "Production" });
  out.push(...fields([["Look", b.blueprint.look], ["Music", b.blueprint.music], ["Notes for the crew", b.blueprint.notes]]));
  return out;
}

/** A file name for the storybook: the title in plain letters, then the kind. */
export function storybookFileName(title: string, ext: "pdf" | "docx"): string {
  const stem = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `${stem || "storybook"}.${ext}`;
}

/**
 * Text the PDF's standard fonts can draw (Windows-1252): curly quotes and dashes stay, anything else
 * outside it (emoji, other scripts) becomes a close stand-in or is dropped, so a page never fails.
 */
export function pdfSafe(text: string): string {
  const keep = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split(""));
  return text
    .normalize("NFC")
    .replace(/[\u2010-\u2012]/g, "-")
    .replace(/\u2026/g, "…")
    .split("")
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (ch === "\n") return ch;
      if (code >= 0x20 && code <= 0x7e) return ch;
      if (code >= 0xa0 && code <= 0xff) return ch;
      if (keep.has(ch)) return ch;
      const plain = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
      return plain.length === 1 && plain.charCodeAt(0) < 0x7f ? plain : "";
    })
    .join("");
}

/** Words wrapped to lines no wider than `max`, measured by `width` (a font's width at a size). */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (width(next) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      // A word longer than a line is broken where it must be.
      let rest = word;
      while (width(rest) > max && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && width(rest.slice(0, cut)) > max) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}
