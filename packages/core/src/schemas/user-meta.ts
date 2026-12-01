import { z } from "zod";

// What people set on a file. Rating, label and keywords are also written to
// XMP sidecars (Phase 3) so Bridge, Premiere and Resolve see them.

export const COLOR_LABELS = ["none", "red", "orange", "yellow", "green", "blue", "purple"] as const;
export type ColorLabel = (typeof COLOR_LABELS)[number];

export const userMetaSchema = z.object({
  rating: z.number().int().min(0).max(5),
  label: z.enum(COLOR_LABELS),
  keywords: z.array(z.string().max(64)).max(200),
  title: z.string().max(400).nullable(),
  description: z.string().max(4000).nullable(),
  /** scene, take, camera, per-project fields. */
  custom: z.record(z.string(), z.string().max(400)),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
export type UserMeta = z.infer<typeof userMetaSchema>;
