import { z } from "zod";
import { isCanonicalRelPath } from "../paths";
import { rateSchema } from "./time";

// Kinds stay compatible with Maiden's ASSET_KINDS (shared/projects-schema.ts);
// Vault adds folder, package (IMF/DCP) and document.
export const ENTRY_KINDS = [
  "folder",
  "video",
  "audio",
  "image",
  "sequence",
  "caption",
  "package",
  "document",
  "other",
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const entryRefSchema = z.object({
  /** "local", "cloud", "relay:<deviceId>". */
  sourceId: z.string().min(1).max(200),
  volumeId: z.string().min(1).max(400),
  /** Relative to the volume's mount point, forward slashes, "" for the root. See paths.ts. */
  path: z
    .string()
    .max(8192)
    .refine(isCanonicalRelPath, "Path must be relative to its volume and use forward slashes"),
});
export type EntryRef = z.infer<typeof entryRefSchema>;

export const entrySchema = z.object({
  ref: entryRefSchema,
  name: z.string().min(1).max(1024),
  kind: z.enum(ENTRY_KINDS),
  /** Bytes. Null for a folder until it has been counted. */
  size: z.number().min(0).nullable(),
  /** ISO 8601. */
  mtime: z.string(),
  ctime: z.string().nullable(),
  fingerprint: z.string().nullable(),
  sequence: z
    .object({
      pattern: z.string(),
      start: z.number().int(),
      count: z.number().int(),
      rate: rateSchema,
    })
    .nullable(),
  package: z
    .object({
      type: z.enum(["IMF", "DCP"]),
      cplCount: z.number().int(),
      title: z.string().nullable(),
    })
    .nullable(),
  offline: z.boolean().default(false),
});
export type Entry = z.infer<typeof entrySchema>;
