import { z } from "zod";

import { clampSeconds, type StoryCharacter, type StoryScene } from "./narrative";
import { jsonObject, languageOf } from "./prompt-recipes";

/**
 * The screenplay pass (Story → "Write the conversations", and by itself after a PDF import).
 * Pure: the server (src/server/screenplay.ts) and the tests use it.
 *
 * A storybook, and a comic or anime most of all, tells its scenes in captions and a few
 * balloons. A film needs people talking. This pass turns every scene into film-ready lines:
 * short spoken lines that fit the clip, a voice-over only where it helps, the clip's length,
 * how it joins the next scene, and what each person wears. Clothes carry from scene to scene
 * unless the story changes them, so one person never changes outfit within a scene or between
 * scenes for no reason.
 *
 * Nothing about what is seen changes (visual, place, action, pictures): only what is said and worn.
 */

/** About how fast people speak on screen, with breaths and reactions: words per second of a clip. */
export const WORDS_PER_SECOND = 2.3;

/** How a scene joins the next one in the film (src/lib/film.ts). */
export const TRANSITIONS = ["cut", "dissolve", "fade to black"] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** A transition as the writer or the person put it, as one the film knows. */
export function transitionOf(raw: string | null | undefined): Transition {
  const t = (raw ?? "").toLowerCase();
  if (/black|fade[- ]?out|fade to|time ?skip|later|next (day|morning)/.test(t)) return "fade to black";
  if (/dissol|cross|blend|fade|match|morph|wipe/.test(t)) return "dissolve";
  return "cut";
}

const s = (n: number) => z.string().trim().max(n);
/** A list the writer may overfill (every cast member in every scene, say): kept, then cut to n. */
const upTo = <T extends z.ZodTypeAny>(item: T, n: number) => z.array(item).transform((a) => a.slice(0, n));
export const answerSchema = z.object({
  characters: upTo(z.object({ name: s(60).min(1), outfit: s(300).default(""), voice: s(300).default("") }), 16).default([]),
  scenes: z
    .array(
      z.object({
        scene: z.coerce.number().int().min(1),
        seconds: z.coerce.number().catch(10),
        dialogue: upTo(z.object({ speaker: s(60).min(1), line: s(300).min(1) }), 8).default([]),
        narration: s(400).nullable().optional().catch(null),
        wardrobe: upTo(z.object({ name: s(60).min(1), outfit: s(300).min(1), why: s(200).optional().catch(undefined) }), 16).default([]),
        transition: s(60).default("cut"),
        audio: s(300).default(""),
      }),
    )
    .min(1),
});
export type ScreenplayAnswer = z.infer<typeof answerSchema>;

export function screenplaySystem(language: string): string {
  const lang = languageOf(language);
  return [
    "You are the screenwriter and costume supervisor of an AI film studio for African storytellers. A story's scenes come from a storybook, a comic or a quick draft: they say what happens, but people barely speak. Turn them into a film that plays like a real movie.",
    `LANGUAGE: every spoken line and voice-over in ${lang?.director ?? "English as Kenyans speak it"}. Natural, everyday speech, never translated-sounding.`,
    `DIALOGUE: for each scene write the conversation the characters in it actually have: 2 to 6 short lines, each said by a character who is in the scene (use their names exactly). Keep every line the book already gives, word for word where it fits. Lines carry the story: what happens, what they feel, what they want next. Each character speaks in their own voice. A clip lasts its seconds and people speak about ${WORDS_PER_SECOND} words a second with pauses, so all the scene's words together (lines and voice-over) must fit inside ${Math.round(WORDS_PER_SECOND * 0.8 * 10) / 10} words per second of the scene. A quiet scene (a reveal, a chase, a lone character) may have one line or none; never fill silence for its own sake.`,
    "VOICE-OVER: at most one short sentence, only where a narrator adds what no one can say (opening, a time jump, the ending). Leave it null when the dialogue carries the scene. Never repeat what is said or seen.",
    "SECONDS: each scene 6 to 15 seconds, long enough for its words and action; one clip is made per scene.",
    "WARDROBE: give every character one main outfit for the story (specific: garments, colours, fabrics, footwear, accessories, in the story's world and look). For each scene list what each character in it wears. A character wears the same outfit as in their previous scene unless the story gives a reason to change (a new day, a ceremony, getting wet, a disguise, a uniform); then say why. Within a scene nobody's clothes change. Bright, vibrant, dignified clothing that suits the place.",
    "VOICES: for every character, how they sound in one short phrase (age, pitch, pace, accent), fitting their role.",
    'TRANSITION: how each scene joins the next: "cut" (same moment or quick action), "dissolve" (a short time or place shift, a mood carried over) or "fade to black" (a big time jump, the end of a chapter, the last scene).',
    "AUDIO: the scene's ambience and music in a few words (no lyrics).",
    'Reply with ONLY JSON, no markdown: {"characters":[{"name":string,"outfit":string,"voice":string}],"scenes":[{"scene":number,"seconds":number,"dialogue":[{"speaker":string,"line":string}],"narration":string|null,"wardrobe":[{"name":string,"outfit":string,"why"?:string}],"transition":"cut"|"dissolve"|"fade to black","audio":string}]}',
  ].join("\n\n");
}

export interface ScreenplayBook {
  title: string;
  logline?: string;
  premise?: string;
  setting?: { place?: string; time?: string; world?: string };
  characters: ReadonlyArray<Pick<StoryCharacter, "name" | "role" | "look" | "voice"> & { outfit?: string }>;
  blueprint?: { look?: string };
}

const clip = (x: string | null | undefined, n: number) => (x ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function screenplayInput(book: ScreenplayBook, scenes: readonly StoryScene[], opts: { culture?: string | null } = {}): string {
  const where = [book.setting?.place, book.setting?.time, opts.culture].map((x) => clip(x, 200)).filter(Boolean).join("; ");
  return [
    `STORY: ${clip(book.title, 120)}${book.logline ? `: ${clip(book.logline, 300)}` : ""}`,
    book.premise ? `PREMISE: ${clip(book.premise, 800)}` : "",
    where ? `WORLD: ${where}${book.setting?.world ? `. ${clip(book.setting.world, 300)}` : ""}` : "",
    book.blueprint?.look ? `LOOK: ${clip(book.blueprint.look, 300)}` : "",
    "CHARACTERS:",
    ...book.characters.map((c) => `- ${clip(c.name, 60)}${c.role ? ` (${clip(c.role, 100)})` : ""}${c.look ? `. Looks: ${clip(c.look, 300)}` : ""}${c.outfit ? `. Outfit: ${clip(c.outfit, 200)}` : ""}${c.voice ? `. Voice: ${clip(c.voice, 150)}` : ""}`),
    "SCENES:",
    ...scenes.map((sc, i) =>
      [
        `${i + 1}. ${clip(sc.title, 120)}${sc.place ? ` — ${clip(sc.place, 80)}` : ""} (${clampSeconds(sc.seconds)} s now)`,
        sc.characters.length ? `   In it: ${sc.characters.join(", ")}` : "",
        sc.summary ? `   What happens: ${clip(sc.summary, 400)}` : "",
        sc.action ? `   Action: ${clip(sc.action, 400)}` : "",
        sc.narration ? `   The book's narration: ${clip(sc.narration, 400)}` : "",
        sc.dialogue.length ? `   The book's lines: ${sc.dialogue.map((d) => `${d.speaker}: "${clip(d.line, 200)}"`).join(" ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseScreenplay(text: string): ScreenplayAnswer | null {
  const r = answerSchema.safeParse(jsonObject(text, "scenes"));
  return r.success ? r.data : null;
}

/** A placeholder an import left ("Not specified") counts as nothing said. */
const given = (x: string | undefined) => (x && !/^(not specified|unspecified|unknown|none|n\/?a|tbd|-)\.?$/i.test(x.trim()) ? x : "");
const absent = /not (present|in (the|this) scene)|absent|off[- ]?screen/i;

const words = (x: string) => x.split(/\s+/).filter(Boolean).length;
const norm = (x: string) => x.trim().toLowerCase();

/**
 * Keeps a scene's words sayable in its clip: lines are dropped from the end until the words
 * (lines and voice-over) fit; the voice-over goes before the first line does.
 */
export function fitWords<T extends { dialogue: Array<{ speaker: string; line: string }>; narration: string | null }>(sc: T, seconds: number): T {
  const budget = Math.max(6, Math.floor(seconds * WORDS_PER_SECOND));
  const dialogue = [...sc.dialogue];
  let narration = sc.narration;
  const total = () => dialogue.reduce((n, d) => n + words(d.line), 0) + (narration ? words(narration) : 0);
  if (total() > budget && narration && dialogue.length) narration = null;
  while (total() > budget && dialogue.length > 1) dialogue.pop();
  return { ...sc, dialogue, narration };
}

/**
 * The story with the screenplay applied: each scene's lines, voice-over, length, transition, audio
 * and wardrobe; each character's outfit and voice. A character a scene lists who is not in the
 * story is left out; a scene the answer skips keeps what it had, with its people dressed as before.
 */
export function applyScreenplay<C extends Pick<StoryCharacter, "name" | "voice"> & { outfit?: string }>(
  characters: readonly C[],
  scenes: readonly StoryScene[],
  answer: ScreenplayAnswer,
): { characters: C[]; scenes: StoryScene[] } {
  const told = new Map(answer.characters.map((c) => [norm(c.name), c]));
  const cast = characters.map((c) => {
    const t = told.get(norm(c.name));
    return { ...c, outfit: t?.outfit || given(c.outfit), voice: given(c.voice) || t?.voice || "" };
  });
  const known = new Map(cast.map((c) => [norm(c.name), c]));
  const byScene = new Map(answer.scenes.map((x) => [x.scene, x]));
  // What each character last wore, so a scene that leaves someone out still dresses them the same.
  const wearing = new Map<string, string>(cast.filter((c) => c.outfit).map((c) => [norm(c.name), c.outfit!]));
  const out = scenes.map((sc, i) => {
    const a = byScene.get(i + 1);
    // A scene the book named no one in takes its people from who speaks and who the writer dressed.
    const people = sc.characters.length
      ? sc.characters
      : [...new Set([...(a?.dialogue ?? []).map((d) => d.speaker), ...(a?.wardrobe ?? []).filter((w) => !absent.test(w.why ?? "")).map((w) => w.name)]
          .filter((n) => known.has(norm(n)))
          .map((n) => known.get(norm(n))!.name))].slice(0, 6);
    const inScene = new Set(people.map(norm));
    for (const w of a?.wardrobe ?? []) if (known.has(norm(w.name)) && !absent.test(w.outfit)) wearing.set(norm(w.name), w.outfit);
    const wardrobe = people
      .filter((n) => known.has(norm(n)) && wearing.get(norm(n)))
      .map((n) => ({ name: known.get(norm(n))!.name, outfit: wearing.get(norm(n))! }))
      .slice(0, 6);
    if (!a) return { ...sc, characters: people, wardrobe };
    const seconds = Math.min(15, Math.max(6, clampSeconds(a.seconds)));
    // Lines only from people in the scene (or in the story, when the scene names no one).
    const speaking = a.dialogue
      .map((d) => ({ speaker: known.get(norm(d.speaker))?.name ?? d.speaker, line: d.line }))
      .filter((d) => (inScene.size ? inScene.has(norm(d.speaker)) : known.has(norm(d.speaker))));
    const fitted = fitWords({ dialogue: speaking, narration: a.narration?.trim() ? a.narration.trim() : null }, seconds);
    return {
      ...sc,
      seconds,
      dialogue: fitted.dialogue,
      narration: fitted.narration,
      transition: transitionOf(a.transition),
      audio: a.audio || sc.audio,
      characters: people,
      wardrobe,
    };
  });
  return { characters: cast, scenes: out };
}

/** Whether a story's scenes read like a film yet: most scenes have someone speaking. */
export function needsScreenplay(scenes: ReadonlyArray<Pick<StoryScene, "dialogue">>): boolean {
  if (!scenes.length) return false;
  return scenes.filter((x) => x.dialogue.length > 0).length < Math.ceil(scenes.length / 2);
}
