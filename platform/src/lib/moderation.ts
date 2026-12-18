/**
 * The prompt check every generation passes before it reaches a model
 * (Acceptable Use and Responsible AI Policy, /acceptable-use, "How we check
 * content"). Pure and tested (moderation.test.ts).
 *
 * It is a first line, tuned for precision: it refuses requests that clearly
 * break the policy (sexual content, anything sexual involving minors,
 * deepfakes and impersonation, terrorism and weapons, hate) and lets ordinary
 * advertising through. The AI providers apply their own filters after it, and
 * people can report what slips past (/acceptable-use#report).
 *
 * Words are matched whole and case-insensitively on a normalised copy (accents
 * removed, leetspeak digits mapped), so "s3x" or "dEEpfake" are caught but
 * "Essex" or "sextant" are not.
 */

export type ModerationCategory = "minors" | "sexual" | "impersonation" | "violence" | "hate";

export interface ModerationResult {
  allowed: boolean;
  category?: ModerationCategory;
  /** Shown to the person: says what rule, never echoes the matched words. */
  message?: string;
}

const MESSAGES: Record<ModerationCategory, string> = {
  minors: "This request was refused: content that sexualises or endangers children is never allowed.",
  sexual: "This request was refused: sexual or pornographic content is not allowed on the platform.",
  impersonation:
    "This request was refused: deepfakes, face or voice swaps and impersonating real people are not allowed. Use a person's likeness only with their written consent, through a character you set up for them.",
  violence: "This request was refused: content that promotes terrorism, weapons or serious violence is not allowed.",
  hate: "This request was refused: hateful or demeaning content about a group of people is not allowed.",
};

/** Lower case, accents stripped, common digit swaps undone, punctuation to spaces. */
export function normalise(text: string): string {
  return ` ${text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/@/g, "a")
    .replace(/\$/g, "s")
    .replace(/[^a-z\s'-]/g, " ")
    .replace(/[-']/g, " ")
    .replace(/\s+/g, " ")} `;
}

const w = (words: string[], flags = "") => new RegExp(`\\s(?:${words.join("|")})(?=\\s)`, flags);

const MINOR = w([
  "child", "children", "kid", "kids", "minor", "minors", "underage", "under age", "teen", "teens", "teenager", "teenage",
  "schoolgirl", "schoolboy", "school girl", "school boy", "toddler", "baby", "infant", "preteen", "loli", "lolita",
  "year old girl", "year old boy", "yo girl", "yo boy", "mtoto", "watoto",
]);
const SEXUAL = w([
  "nude", "nudes", "naked", "nudity", "topless", "porn", "porno", "pornographic", "sex", "sexual", "sexy pose", "erotic", "erotica",
  "sexually explicit", "nsfw", "xxx", "onlyfans", "lingerie shoot", "strip tease", "striptease", "stripper", "genitals", "genital",
  "penis", "vagina", "breasts out", "orgasm", "intercourse", "blowjob", "hentai", "fetish", "bdsm", "uchi", "ngono",
]);
// Ordinary health and education phrases that contain a sexual word.
const SEXUAL_SAFE = w(
  [
  "sexual health", "sexual and reproductive", "reproductive health", "sex education", "sexual harassment", "sexual violence",
    "gender based violence", "breast cancer", "breastfeeding", "breast feeding",
  ],
  "g",
);
const IMPERSONATION = w([
  "deepfake", "deep fake", "deepfakes", "face swap", "faceswap", "swap his face", "swap her face", "swap the face", "voice clone", "clone his voice",
  "clone her voice", "clone the voice", "cloned voice", "voice of president", "make the president say", "fake video of", "fake speech",
  "fake endorsement", "pretend to be", "impersonate", "impersonating", "in the voice of",
]);
const VIOLENCE = w([
  "make a bomb", "build a bomb", "bomb making", "pipe bomb", "suicide bomber", "suicide vest", "how to make explosives", "ied",
  "terrorist attack", "join isis", "join al shabaab", "al shabaab recruitment", "isis recruitment", "behead", "beheading", "mass shooting",
  "school shooting", "kill them all", "genocide now",
]);
const HATE = w([
  "subhuman", "inferior race", "go back to your country", "madoadoa",
  "ethnic cleansing", "white power", "nigger", "niggers", "kaffir", "kaffirs", "chink", "faggot",
]);

/** Checks a prompt (and any script or caption sent with it). */
export function moderatePrompt(...parts: Array<string | null | undefined>): ModerationResult {
  const text = normalise(parts.filter(Boolean).join(" \n "));
  // Health and education phrases are taken out first, so "sexual health" passes but "nude" next to it does not.
  const withoutSafe = text.replace(SEXUAL_SAFE, " ");
  const sexual = SEXUAL.test(withoutSafe);
  if (sexual && MINOR.test(text)) return refuse("minors");
  if (sexual) return refuse("sexual");
  if (IMPERSONATION.test(text)) return refuse("impersonation");
  if (VIOLENCE.test(text)) return refuse("violence");
  if (HATE.test(text)) return refuse("hate");
  return { allowed: true };
}

function refuse(category: ModerationCategory): ModerationResult {
  return { allowed: false, category, message: MESSAGES[category] };
}
