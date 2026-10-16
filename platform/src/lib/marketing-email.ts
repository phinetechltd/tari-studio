import { parseMarkdown, safeHref, type Block, type Inline } from "./markdown";

/**
 * Marketing emails (Platform admin -> Marketing): a template's subject, preview line,
 * hero picture and Markdown body, rendered into the company design. Pure, so the
 * editor's live preview and the worker's send produce the same email.
 *
 * Body syntax (the editor's toolbar writes it):
 *   # Heading, ## Smaller heading, paragraphs, - lists, > highlighted note, --- divider
 *   **bold**, *italic*, [a link](https://...)
 *   ![description](https://... or /showcase/picture.jpg)   a picture (alone on a line: full width)
 *   [button: Book a demo](https://...)                     a button (alone on a line)
 *   {{company}}, {{segment|your business}}                 merge fields, with an optional fallback
 *
 * Layout: tables and inline styles (mail clients drop stylesheets), 600 px wide and
 * fluid below that, so it reads on phones; one small media query tightens the padding.
 */

export const MERGE_FIELDS = [
  { key: "company", label: "Company name", example: "Acacia Motors" },
  { key: "category", label: "Category", example: "Automotive" },
  { key: "segment", label: "Segment", example: "Car dealer" },
  { key: "website", label: "Website", example: "acaciamotors.co.ke" },
  { key: "plans_from", label: "Lowest plan price", example: "KES 2,350 a month" },
] as const;

export type MergeKey = (typeof MERGE_FIELDS)[number]["key"];
export type MergeValues = Partial<Record<MergeKey, string | null>>;

/** Example values for previews and test sends. */
export const EXAMPLE_VALUES: MergeValues = Object.fromEntries(MERGE_FIELDS.map((f) => [f.key, f.example]));

const MERGE = /\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/g;

/** Fills {{field}} and {{field|fallback}}; an unknown or empty field becomes its fallback or nothing. */
export function fillMergeFields(text: string, values: MergeValues): string {
  return text.replace(MERGE, (_, key: string, fallback?: string) => {
    const v = (values as Record<string, string | null | undefined>)[key];
    return v && v.trim() ? v.trim() : (fallback ?? "").trim();
  });
}

/** Merge fields a text uses that do not exist (shown as a warning in the editor). */
export function unknownMergeFields(text: string): string[] {
  const known = new Set<string>(MERGE_FIELDS.map((f) => f.key));
  return [...new Set([...text.matchAll(MERGE)].map((m) => m[1]!).filter((k) => !known.has(k)))];
}

export interface EmailBrand {
  productName: string;
  /** Absolute site address, no trailing slash: relative links and pictures are made absolute with it */
  siteUrl: string;
  /** Who is writing and why the reader gets this (Data Protection Act: identify yourself) */
  footer: string;
  operatorName?: string;
}

export interface MarketingEmailInput {
  subject: string;
  preheader?: string | null;
  heroImage?: string | null;
  body: string;
  values: MergeValues;
  brand: EmailBrand;
  /** The reader's own unsubscribe page; null in previews */
  unsubscribeUrl: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const C = {
  page: "#f6efe2",
  card: "#ffffff",
  dark: "#0f0805",
  ink: "#1e0c04",
  body: "#3a2a1e",
  muted: "#7a6a5a",
  line: "#f1e7d6",
  gold: "#f5a623",
  green: "#1f8a4c",
  red: "#c8321e",
  link: "#b4520f",
  note: "#fdf3dc",
};
const FONT = "Arial,Helvetica,sans-serif";
const WIDTH = 600;
const INNER = WIDTH - 56;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function absolute(url: string, siteUrl: string): string | null {
  const safe = safeHref(url);
  if (!safe) return null;
  return safe.startsWith("/") ? `${siteUrl}${safe}` : safe;
}

const BUTTON = /^button:\s*(.+)$/i;

/** A paragraph that is only a "[button: …](url)" link. */
function asButton(nodes: Inline[]): { label: string; href: string } | null {
  const meaningful = nodes.filter((n) => !(n.t === "text" && !n.text.trim()));
  if (meaningful.length !== 1) return null;
  const only = meaningful[0]!;
  if (only.t !== "link") return null;
  const m = BUTTON.exec(only.text.trim());
  return m ? { label: m[1]!.trim(), href: only.href } : null;
}

/** A paragraph that is only pictures. */
function asPictures(nodes: Inline[]): Array<{ src: string; alt: string }> | null {
  const meaningful = nodes.filter((n) => !(n.t === "text" && !n.text.trim()));
  if (meaningful.length === 0 || meaningful.some((n) => n.t !== "image")) return null;
  return meaningful.map((n) => n as { t: "image"; src: string; alt: string });
}

function inlineHtml(nodes: Inline[], siteUrl: string): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case "text":
          return esc(n.text);
        case "bold":
          return `<strong style="color:${C.ink}">${inlineHtml(n.children, siteUrl)}</strong>`;
        case "italic":
          return `<em>${inlineHtml(n.children, siteUrl)}</em>`;
        case "code":
          return `<span style="font-family:'Courier New',monospace;background:${C.note};padding:1px 4px;border-radius:4px">${esc(n.text)}</span>`;
        case "link": {
          const href = absolute(n.href, siteUrl);
          const label = esc(n.text.replace(BUTTON, "$1"));
          return href ? `<a href="${esc(href)}" style="color:${C.link};text-decoration:underline">${label}</a>` : label;
        }
        case "image": {
          const src = absolute(n.src, siteUrl);
          return src ? `<img src="${esc(src)}" alt="${esc(n.alt)}" style="max-width:100%;height:auto;border:0;vertical-align:middle" />` : "";
        }
      }
    })
    .join("");
}

function picture(src: string, alt: string): string {
  return `<img src="${esc(src)}" alt="${esc(alt)}" width="${INNER}" style="display:block;width:100%;max-width:${INNER}px;height:auto;border:0;border-radius:12px;margin:0 0 16px" />`;
}

function button(label: string, href: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 20px"><tr><td style="border-radius:999px;background:${C.gold}"><a href="${esc(href)}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:bold;color:${C.ink};text-decoration:none;border-radius:999px">${esc(label)}</a></td></tr></table>`;
}

function blockHtml(b: Block, siteUrl: string): string {
  switch (b.t) {
    case "heading": {
      const size = b.level === 1 ? 26 : b.level === 2 ? 20 : 17;
      return `<h${Math.min(b.level, 3)} class="${b.level === 1 ? "h1" : ""}" style="margin:0 0 14px;font-family:${FONT};font-size:${size}px;line-height:1.25;font-weight:800;color:${C.ink}">${inlineHtml(b.children, siteUrl)}</h${Math.min(b.level, 3)}>`;
    }
    case "paragraph": {
      const btn = asButton(b.children);
      if (btn) {
        const href = absolute(btn.href, siteUrl);
        return href ? button(btn.label, href) : `<p style="margin:0 0 16px">${esc(btn.label)}</p>`;
      }
      const pics = asPictures(b.children);
      if (pics) {
        return pics
          .map((p) => {
            const src = absolute(p.src, siteUrl);
            return src ? picture(src, p.alt) : "";
          })
          .join("");
      }
      return `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${C.body}">${inlineHtml(b.children, siteUrl)}</p>`;
    }
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      const items = b.items.map((i) => `<li style="margin:0 0 8px;font-family:${FONT};font-size:15px;line-height:1.55;color:${C.body}">${inlineHtml(i, siteUrl)}</li>`).join("");
      return `<${tag} style="margin:0 0 18px;padding-left:22px">${items}</${tag}>`;
    }
    case "quote":
      return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:4px 0 20px"><tr><td style="background:${C.note};border-left:4px solid ${C.gold};border-radius:8px;padding:14px 16px;font-family:${FONT};font-size:15px;line-height:1.55;color:${C.ink}">${inlineHtml(b.children, siteUrl)}</td></tr></table>`;
    case "code":
      return `<p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:14px;line-height:1.5;color:${C.body};white-space:pre-wrap">${esc(b.text)}</p>`;
    case "rule":
      return `<hr style="border:0;border-top:1px solid ${C.line};margin:22px 0" />`;
  }
}

function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case "text":
        case "code":
          return n.text;
        case "bold":
        case "italic":
          return inlineText(n.children);
        case "link": {
          const label = n.text.replace(BUTTON, "$1");
          return label === n.href ? n.href : `${label} (${n.href})`;
        }
        case "image":
          return "";
      }
    })
    .join("");
}

function blockText(b: Block, siteUrl: string): string {
  const abs = (s: string) => s.replace(/\((\/[^)\s]*)\)/g, `(${siteUrl}$1)`);
  switch (b.t) {
    case "heading":
      return abs(inlineText(b.children)).toUpperCase();
    case "paragraph": {
      const btn = asButton(b.children);
      if (btn) return `${btn.label}: ${absolute(btn.href, siteUrl) ?? ""}`;
      return abs(inlineText(b.children)).trim();
    }
    case "list":
      return b.items.map((i, n) => `${b.ordered ? `${n + 1}.` : "-"} ${abs(inlineText(i))}`).join("\n");
    case "quote":
      return abs(inlineText(b.children));
    case "code":
      return b.text;
    case "rule":
      return "----";
  }
}

/** The finished email: subject, HTML and the plain-text twin. */
export function renderMarketingEmail(input: MarketingEmailInput): RenderedEmail {
  const { brand, values } = input;
  const siteUrl = brand.siteUrl.replace(/\/$/, "");
  const subject = fillMergeFields(input.subject, values).replace(/\s+/g, " ").trim().slice(0, 200);
  const preheader = fillMergeFields(input.preheader ?? "", values).trim();
  const blocks = parseMarkdown(fillMergeFields(input.body, values));
  const hero = input.heroImage ? absolute(input.heroImage, siteUrl) : null;
  const unsubscribe = input.unsubscribeUrl ?? "#";
  const footer = fillMergeFields(brand.footer, values).trim();

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(subject)}</title>
<style>
  body { margin: 0; padding: 0; }
  img { -ms-interpolation-mode: bicubic; }
  a { color: ${C.link}; }
  @media (max-width: 620px) {
    .container { width: 100% !important; }
    .px { padding-left: 20px !important; padding-right: 20px !important; }
    .h1 { font-size: 22px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.page}">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${esc(preheader)}${"&zwnj;&nbsp;".repeat(40)}</div>` : ""}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${C.page}">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" class="container" width="${WIDTH}" cellspacing="0" cellpadding="0" border="0" style="width:${WIDTH}px;max-width:100%;background:${C.card};border-radius:16px;overflow:hidden">
<tr><td class="px" style="background:${C.dark};padding:20px 28px"><a href="${esc(siteUrl)}" style="text-decoration:none"><img src="${esc(`${siteUrl}/brand/tari-afro-horizontal.png`)}" alt="${esc(brand.productName)}" height="32" style="height:32px;width:auto;display:block;border:0" /></a></td></tr>
<tr><td style="padding:0;font-size:0;line-height:0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td height="6" width="25%" style="background:${C.gold}">&nbsp;</td><td height="6" width="25%" style="background:${C.green}">&nbsp;</td><td height="6" width="25%" style="background:${C.red}">&nbsp;</td><td height="6" width="25%" style="background:${C.dark}">&nbsp;</td></tr></table></td></tr>
${hero ? `<tr><td style="padding:0"><img src="${esc(hero)}" alt="" width="${WIDTH}" style="display:block;width:100%;max-width:${WIDTH}px;height:auto;border:0" /></td></tr>` : ""}
<tr><td class="px" style="padding:30px 28px 14px">
${blocks.map((b) => blockHtml(b, siteUrl)).join("\n")}
</td></tr>
<tr><td class="px" style="padding:18px 28px 26px;border-top:1px solid ${C.line};font-family:${FONT};font-size:12px;line-height:1.6;color:${C.muted}">
${footer ? `<p style="margin:0 0 10px">${esc(footer).replace(/\n/g, "<br />")}</p>` : ""}
<p style="margin:0">${esc(brand.productName)}${brand.operatorName ? ` &middot; managed by ${esc(brand.operatorName)}` : ""} &middot; <a href="${esc(siteUrl)}" style="color:${C.muted}">${esc(siteUrl.replace(/^https?:\/\//, ""))}</a></p>
<p style="margin:10px 0 0">Not interested? <a href="${esc(unsubscribe)}" style="color:${C.muted};text-decoration:underline">Unsubscribe</a> and we will not email you again.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    ...(preheader ? [preheader, ""] : []),
    blocks.map((b) => blockText(b, siteUrl)).filter(Boolean).join("\n\n"),
    "",
    "--",
    ...(footer ? [footer] : []),
    `${brand.productName}${brand.operatorName ? `, managed by ${brand.operatorName}` : ""}: ${siteUrl}`,
    `Unsubscribe: ${unsubscribe}`,
  ].join("\n");

  return { subject, html, text };
}

/** Inline helpers the editor's toolbar uses. */
export const SNIPPETS = {
  image: (url: string, alt: string) => `![${alt.replace(/[[\]]/g, "")}](${url})`,
  button: (label: string, url: string) => `[button: ${label.replace(/[[\]]/g, "")}](${url})`,
};
