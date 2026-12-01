import { z } from "zod";
import { ENTRY_KINDS, entryRefSchema } from "./entry";
import { MAX_LIST_LIMIT } from "./listing";
import { QC_VERDICTS } from "./qc";
import { COLOR_LABELS } from "./user-meta";

// A search, and the saved form a smart collection keeps. DATA_MODEL.md names
// this schema without sketching it; this is a first cut for the fields the
// spec lists (names, metadata, notes, keywords, rating, label, QC verdict).

export const searchQuerySchema = z.object({
  /** Matched against names, keywords, notes and metadata. */
  text: z.string().max(400),
  /** Search inside this folder; null = the whole index. */
  scope: entryRefSchema.nullable(),
  kinds: z.array(z.enum(ENTRY_KINDS)).max(ENTRY_KINDS.length).nullable(),
  ratingMin: z.number().int().min(0).max(5).nullable(),
  /** True = only files nobody has rated. */
  unrated: z.boolean(),
  labels: z.array(z.enum(COLOR_LABELS)).max(COLOR_LABELS.length).nullable(),
  qcVerdicts: z.array(z.enum(QC_VERDICTS)).max(QC_VERDICTS.length).nullable(),
  /** ISO 8601; only items added on or after this moment. */
  addedSince: z.string().nullable(),
  cursor: z.string().max(64).nullable(),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;
