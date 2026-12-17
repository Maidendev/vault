import { z } from "zod";
import { ENTRY_KINDS, entryRefSchema } from "./entry";

// Indexed folders. Vault keeps track of a folder (and everything under it) only after the
// person switches Indexing on for it: right-click a folder or a drive ▸ Indexing. Nothing
// else on the computer is crawled, so the work and any content-search cost stay inside the
// folders the person chose. The list is kept in the app's own data folder
// (`indexed.json`), never beside the person's files.

export const MAX_INDEXED_FOLDERS = 200;

/** "on": kept up to date. "paused": remembered, but not crawled until resumed. */
export const INDEXING_STATES = ["on", "paused"] as const;
export type IndexingState = (typeof INDEXING_STATES)[number];

/** What the last full pass over the folder found. */
export const indexScanSchema = z.object({
  /** ISO 8601: when the pass finished. */
  at: z.string(),
  files: z.number().int().min(0),
  /** Video, audio and picture files: what content search would look inside. */
  clips: z.number().int().min(0),
  bytes: z.number().int().min(0),
});
export type IndexScan = z.infer<typeof indexScanSchema>;

export const indexedFolderSchema = z.object({
  /** The folder or drive (path "" is a whole drive). */
  folder: entryRefSchema,
  /** What to call it in the page: the folder's name, or the drive's. */
  name: z.string().min(1).max(300),
  state: z.enum(INDEXING_STATES),
  /** ISO 8601. */
  addedAt: z.string(),
  /** Null until the first pass finishes. */
  scan: indexScanSchema.nullable(),
});
export type IndexedFolder = z.infer<typeof indexedFolderSchema>;

export const indexedFoldersFileSchema = z.object({
  version: z.literal(1),
  folders: z.array(indexedFolderSchema).max(MAX_INDEXED_FOLDERS),
});

/** An indexed folder as the page sees it: with whether a pass is running right now. */
export const indexedFolderStatusSchema = indexedFolderSchema.extend({
  scanning: z.boolean(),
});
export type IndexedFolderStatus = z.infer<typeof indexedFolderStatusSchema>;
export const indexedFoldersSchema = z.array(indexedFolderStatusSchema).max(MAX_INDEXED_FOLDERS);

/**
 * One file in the catalog (`catalog.db` in the app's data folder): where it is and what it
 * looked like on the last pass. The fingerprint is size and modified time, which a rename or
 * a move on the same drive doesn't change, so the same file is recognised at its new name.
 */
export const catalogEntrySchema = z.object({
  volumeId: z.string().min(1).max(400),
  /** Relative to the drive, forward slashes. */
  path: z.string().min(1).max(8192),
  name: z.string().min(1).max(1024),
  kind: z.enum(ENTRY_KINDS),
  size: z.number().int().min(0),
  /** Whole milliseconds since 1970. */
  mtimeMs: z.number().int(),
  fingerprint: z.string().min(1).max(100),
});
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

/** What the person asks for: switch on (or resume), pause, or stop and forget. */
export const INDEXING_ACTIONS = ["on", "paused", "off"] as const;
export type IndexingAction = (typeof INDEXING_ACTIONS)[number];

/**
 * The indexed folder that covers a place: the place itself or a folder above it on the
 * same drive (the nearest one). `caseless` is true where "Clips" and "clips" are the same
 * folder (Windows, macOS).
 */
export function coveringIndex<T extends { folder: { volumeId: string; path: string } }>(
  list: readonly T[],
  place: { volumeId: string; path: string },
  caseless: boolean,
): T | null {
  const norm = (p: string) => (caseless ? p.toLowerCase() : p);
  const target = norm(place.path);
  let best: T | null = null;
  for (const item of list) {
    if (item.folder.volumeId !== place.volumeId) continue;
    const root = norm(item.folder.path);
    const covers = root === "" || target === root || target.startsWith(`${root}/`);
    if (covers && (best === null || item.folder.path.length > best.folder.path.length)) best = item;
  }
  return best;
}
