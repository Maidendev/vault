import { z } from "zod";
import { ENTRY_KINDS, entryRefSchema, entrySchema } from "./entry";
import { rateSchema } from "./time";

// The pieces of the Source interface that DATA_MODEL.md names but doesn't
// sketch: how a folder is listed (paged, sorted, filtered) and what a Source
// reports back. ThumbSize, PlaybackPlan and ChangeEvent are first sketches;
// Phase 2 (thumbnails, player) and the watcher will tighten them.

export const SORT_KEYS = ["name", "mtime", "size", "kind"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const listSortSchema = z.object({
  key: z.enum(SORT_KEYS),
  dir: z.enum(["asc", "desc"]),
});
export type ListSort = z.infer<typeof listSortSchema>;

export const MAX_LIST_LIMIT = 1000;

export const listOptionsSchema = z.object({
  /** Opaque; pass back `nextCursor` from the previous page, or null for the first page. */
  cursor: z.string().max(64).nullable(),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT),
  sort: listSortSchema,
  /** Keep only these kinds (folders always stay). Null = everything. */
  kinds: z.array(z.enum(ENTRY_KINDS)).max(ENTRY_KINDS.length).nullable(),
  /** Show dotfiles. OS junk (.DS_Store, Thumbs.db…) stays hidden either way. */
  showHidden: z.boolean(),
});
export type ListOptions = z.infer<typeof listOptionsSchema>;

export const DEFAULT_LIST_OPTIONS: ListOptions = {
  cursor: null,
  limit: 500,
  sort: { key: "name", dir: "asc" },
  kinds: null,
  showHidden: false,
};

export const listPageSchema = z.object({
  dir: entryRefSchema,
  entries: z.array(entrySchema).max(MAX_LIST_LIMIT),
  nextCursor: z.string().max(64).nullable(),
  /** Items in the folder after filtering, across every page. */
  total: z.number().int().min(0),
  /** Items left out because they couldn't be read (no permission, symlink, odd name). */
  skipped: z.number().int().min(0),
  /** Search only: the search stopped early (too many matches, or it ran out of time). */
  truncated: z.boolean().optional(),
});
export type ListPage = z.infer<typeof listPageSchema>;

/** Picture tiers, named by the longest side they're made at. "preview" is what the preview panel shows. */
export const THUMB_SIZES = ["small", "medium", "large", "preview"] as const;
export const thumbSizeSchema = z.enum(THUMB_SIZES);
export type ThumbSize = z.infer<typeof thumbSizeSchema>;

export const THUMB_PIXELS: Readonly<Record<ThumbSize, number>> = {
  small: 160,
  medium: 320,
  large: 640,
  preview: 1600,
};

/** The smallest tier that stays sharp for a card `cssWidth` pixels wide on a screen with this pixel ratio. */
export function thumbSizeFor(cssWidth: number, pixelRatio = 1): ThumbSize {
  const wanted = cssWidth * Math.max(1, pixelRatio);
  return (["small", "medium", "large"] as const).find((s) => THUMB_PIXELS[s] >= wanted) ?? "large";
}

/**
 * How to play something. `native`: the window plays the file as it is. `proxy`:
 * a copy the window can play is being made (`progress` 0..1, null if unknown)
 * and `url` is set once `ready`; `error` is set instead if it couldn't be made.
 * Ask again (same arguments) to see how it's going.
 */
export const playbackPlanSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("native"), url: z.string() }),
  z.object({
    kind: z.literal("proxy"),
    url: z.string().nullable(),
    ready: z.boolean(),
    progress: z.number().min(0).max(1).nullable().default(null),
    error: z.string().max(500).nullable().default(null),
  }),
  z.object({ kind: z.literal("stream"), url: z.string() }),
  z.object({ kind: z.literal("external"), app: z.enum(["maidenplayer"]) }),
]);
export type PlaybackPlan = z.infer<typeof playbackPlanSchema>;

/**
 * What to play. `auto`: the file itself, natively when the window can, otherwise
 * a proxy. `proxy`: always a proxy (the window failed to play the file).
 * `sequence`: the run of numbered frames around this frame, as one clip at
 * `frameRate` (frames have none of their own; null means 24).
 */
export const playOptionsSchema = z.object({
  mode: z.enum(["auto", "proxy", "sequence"]),
  frameRate: rateSchema.nullable(),
});
export type PlayOptions = z.infer<typeof playOptionsSchema>;
export const DEFAULT_PLAY_OPTIONS: PlayOptions = { mode: "auto", frameRate: null };

export const changeEventSchema = z.object({
  type: z.enum(["added", "removed", "changed"]),
  ref: entryRefSchema,
});
export type ChangeEvent = z.infer<typeof changeEventSchema>;
