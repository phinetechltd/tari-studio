/**
 * A Studio project remembers what it has made. When a new request has no attached files but its
 * words point back ("the same woman", "that character", "the last video", "continue it", "use the
 * picture from before"), the quote carries the matching earlier media as references: the
 * project's attached files and its finished results, most recent first. Pure: the server
 * (src/server/studio.ts) and the tests use it. The quote lists what was picked; each can be
 * removed with one click before Generate.
 */

export type RefKind = "IMAGE" | "VIDEO" | "AUDIO";

export interface RefsWanted {
  /** The words that pointed back, for the quote's note */
  phrase: string;
  kinds: RefKind[];
}

const POINTER =
  /\b(?:(?:the\s+)?same\s+(?:\w+\s+)?(?:woman|man|lady|guy|girl|boy|person|people|kid|child|family|couple|character|characters|face|model|product|item|bottle|shoe|car|look|outfit|style|place|setting|scene|shop|room|logo|voice|song|music|audio|picture|image|photo|video|clip)|(?:that|this)\s+(?:same\s+)?(?:woman|man|lady|guy|girl|boy|person|character|face|product|picture|image|photo|video|clip|scene|song|voice|audio)|(?:the\s+)?(?:last|previous|earlier)\s+(?:one|picture|image|photo|video|clip|song|audio|result|scene)|continue\s+(?:it|this|that|the\s+(?:video|clip|story|scene))|(?:carry|pick)\s+on\s+from|(?:from|as)\s+before|from\s+earlier|(?:like|as)\s+(?:last\s+time|the\s+last\s+one)|again\s+with\s+(?:her|him|them|it))\b/i;

const VIDEO_WORDS = /\b(video|clip|continue|carry on|footage|scene)\b/i;
const AUDIO_WORDS = /\b(song|music|audio|voice|jingle|sound)\b/i;
const IMAGE_WORDS = /\b(woman|man|lady|guy|girl|boy|person|people|kid|child|family|couple|character|characters|face|model|product|item|bottle|shoe|car|look|outfit|style|place|setting|shop|room|logo|picture|image|photo)\b/i;

/** Whether the words point back to earlier media, and to which kinds; null when they do not. */
export function refsWanted(words: string): RefsWanted | null {
  const m = POINTER.exec(words);
  if (!m) return null;
  const phrase = m[0].trim();
  const kinds = new Set<RefKind>();
  if (IMAGE_WORDS.test(phrase)) kinds.add("IMAGE");
  if (VIDEO_WORDS.test(phrase)) kinds.add("VIDEO");
  if (AUDIO_WORDS.test(phrase)) kinds.add("AUDIO");
  // "the last one", "from before": whatever the project made last, pictures first.
  if (kinds.size === 0) kinds.add("IMAGE");
  return { phrase, kinds: [...kinds] };
}

export interface RefCandidate {
  /** "attachment:<id>" or "asset:<id>" */
  ref: string;
  kind: RefKind | string;
  createdAt: Date | string;
  durationSeconds?: number | null;
}

/** How many of each kind one request carries (within what video and image models take). */
export const SESSION_REF_LIMITS: Record<RefKind, number> = { IMAGE: 2, VIDEO: 1, AUDIO: 1 };

/**
 * The earlier media to carry: of each wanted kind, the most recent first, at most the limit, with
 * clips and audio within 30 seconds each in total. "The last video" also brings no pictures along.
 */
export function pickSessionRefs<T extends RefCandidate>(candidates: readonly T[], wanted: RefsWanted, limits: Partial<Record<RefKind, number>> = {}): T[] {
  const newest = [...candidates].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const out: T[] = [];
  for (const kind of wanted.kinds) {
    const cap = limits[kind] ?? SESSION_REF_LIMITS[kind];
    let seconds = 0;
    for (const c of newest) {
      if (c.kind !== kind || out.filter((o) => o.kind === kind).length >= cap) continue;
      const d = c.durationSeconds ?? 0;
      if (kind !== "IMAGE" && seconds + d > 30) continue;
      seconds += d;
      out.push(c);
    }
  }
  return out;
}
