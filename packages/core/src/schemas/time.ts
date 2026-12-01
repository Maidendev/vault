import { z } from "zod";

// Time is integer frames against an exact rational rate, never float seconds.
// Same shape as Maiden's `Rational` (shared/rational-time.ts).

export const rateSchema = z.object({
  num: z.number().int().positive(),
  den: z.number().int().positive(),
});
export type Rate = z.infer<typeof rateSchema>;

export const frameRefSchema = z.object({
  /** Frames from the start of the media. */
  frame: z.number().int().min(0),
  /** e.g. {num: 24000, den: 1001}. */
  rate: rateSchema,
  /** Display only. */
  dropFrame: z.boolean().default(false),
});
export type FrameRef = z.infer<typeof frameRefSchema>;

/** [start, end) in frames. */
export const frameRangeSchema = z.object({ start: z.number().int(), end: z.number().int() });
export type FrameRange = z.infer<typeof frameRangeSchema>;
