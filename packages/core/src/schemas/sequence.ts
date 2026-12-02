import { z } from "zod";
import type { Rate } from "./time";

// What the page is told about an image sequence: enough to say "240 frames" and
// play it, never a path. The frames themselves stay on disk.

export const sequenceInfoSchema = z.object({
  /** For display, e.g. "plate.[1001-1240].dpx". */
  label: z.string().min(1).max(1200),
  first: z.number().int().min(0),
  last: z.number().int().min(0),
  count: z.number().int().min(2),
  /** Frame numbers missing elsewhere in the same group of files; this run has none. */
  gaps: z.number().int().min(0),
  /** The extension without its dot, lowercase. */
  format: z.string().min(1).max(8),
});
export type SequenceInfo = z.infer<typeof sequenceInfoSchema>;

/** Frame rates a person can pick for a sequence, which has none of its own. Exact rationals. */
export const FRAME_RATE_PRESETS: readonly { label: string; rate: Rate }[] = [
  { label: "23.976", rate: { num: 24000, den: 1001 } },
  { label: "24", rate: { num: 24, den: 1 } },
  { label: "25", rate: { num: 25, den: 1 } },
  { label: "29.97", rate: { num: 30000, den: 1001 } },
  { label: "30", rate: { num: 30, den: 1 } },
  { label: "48", rate: { num: 48, den: 1 } },
  { label: "50", rate: { num: 50, den: 1 } },
  { label: "59.94", rate: { num: 60000, den: 1001 } },
  { label: "60", rate: { num: 60, den: 1 } },
];

export const DEFAULT_SEQUENCE_RATE: Rate = { num: 24, den: 1 };
