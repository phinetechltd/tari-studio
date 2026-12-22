import { z } from "zod";

/**
 * What a person can say about a finished image or video in one tap. The reasons
 * are what the Studio learns from (src/server/brand-memory.ts), so they are a
 * fixed list rather than free text: short, about the look, never about people.
 */

export const LIKE_REASONS = ["Love the lighting", "Product looks right", "On-brand colours", "Great composition", "Natural, real people", "Good movement", "Right setting"] as const;
export const DISLIKE_REASONS = ["Off-brand colours", "Product looks wrong", "Too busy", "People look unnatural", "Wrong setting", "Garbled text or logo", "Too dark", "Camera too shaky"] as const;

const ALL_REASONS: ReadonlySet<string> = new Set<string>([...LIKE_REASONS, ...DISLIKE_REASONS]);

export const feedbackSchema = z
  .object({
    rating: z.enum(["UP", "DOWN"]).nullable().optional(),
    reasons: z.array(z.string().max(60)).max(6).optional(),
    kept: z.boolean().optional(),
  })
  .refine((v) => v.rating !== undefined || v.reasons !== undefined || v.kept !== undefined, "Nothing to save.");
export type FeedbackInput = z.infer<typeof feedbackSchema>;

/** Only reasons from the lists, matching the rating (a "like" reason cannot go with a thumbs down), without repeats. */
export function cleanReasons(rating: "UP" | "DOWN" | null | undefined, reasons: readonly string[] | undefined): string[] {
  if (!rating || !reasons) return [];
  const allowed: readonly string[] = rating === "UP" ? LIKE_REASONS : DISLIKE_REASONS;
  return [...new Set(reasons.filter((r) => ALL_REASONS.has(r) && allowed.includes(r)))];
}
