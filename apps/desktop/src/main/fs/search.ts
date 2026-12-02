import {
  compareEntries,
  isHiddenName,
  isJunkName,
  isSafeSegment,
  joinRelPath,
  kindForName,
  type Entry,
  type EntryKind,
  type EntryRef,
  type ListPage,
} from "@maiden-vault/core";
import fs from "node:fs/promises";
import path from "node:path";

// Searching by name. Read-only: nothing here changes a user's disk.
//
// Walks the folder the person is in and everything under it, breadth first, so
// matches near the top turn up first. It never follows links or junctions (a
// search can't wander off its drive), skips OS junk and, unless asked, dotfiles,
// and stops when it has enough matches or has used up its time. A folder of
// 50k items under a Dropbox tree is the case this is built for: the person gets
// what was found so far, with `truncated` set, instead of a frozen window.

export interface SearchOptions {
  /** The most matches to return. */
  limit: number;
  showHidden: boolean;
  /** Stop looking after this long. */
  timeBudgetMs: number;
  /** Stop looking after this many folders. */
  maxFolders: number;
  /** Checked between folders; true ends the walk early (a newer search replaced this one). */
  isCancelled?: () => boolean;
}

export const DEFAULT_SEARCH_OPTIONS: Omit<SearchOptions, "limit"> = {
  showHidden: false,
  timeBudgetMs: 10_000,
  maxFolders: 100_000,
};

const FOLDERS_AT_ONCE = 8;
const STAT_CONCURRENCY = 32;

/** The words of a search, lower-cased. Every word has to appear in a name for it to match. */
export function searchTerms(text: string): string[] {
  return text
    .normalize("NFC")
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term !== "");
}

export function matchesTerms(name: string, terms: readonly string[]): boolean {
  if (terms.length === 0) return false;
  const lower = name.normalize("NFC").toLowerCase();
  return terms.every((term) => lower.includes(term));
}

interface Found {
  rel: string;
  name: string;
  kind: EntryKind;
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Items under `absRoot` whose names contain every word of `text`. `scope` is the
 * folder's reference; each result's reference is built from it, so the page can
 * select, preview and open results exactly like items from a listing.
 */
export async function searchDirectory(
  absRoot: string,
  scope: EntryRef,
  text: string,
  opts: SearchOptions,
): Promise<ListPage> {
  const terms = searchTerms(text);
  const empty: ListPage = { dir: scope, entries: [], nextCursor: null, total: 0, skipped: 0 };
  if (terms.length === 0) return empty;

  const started = Date.now();
  const found: Found[] = [];
  let skipped = 0;
  let truncated = false;
  let visited = 0;
  let queue: { abs: string; rel: string }[] = [{ abs: absRoot, rel: scope.path }];

  while (queue.length > 0 && !truncated) {
    if (opts.isCancelled?.()) return empty;
    if (Date.now() - started > opts.timeBudgetMs || visited >= opts.maxFolders) {
      truncated = true;
      break;
    }
    const batch = queue.slice(0, FOLDERS_AT_ONCE);
    queue = queue.slice(FOLDERS_AT_ONCE);
    visited += batch.length;

    const listed = await Promise.all(
      batch.map(async (folder) => ({
        folder,
        dirents: await fs.readdir(folder.abs, { withFileTypes: true }).catch(() => null),
      })),
    );

    for (const { folder, dirents } of listed) {
      if (dirents === null) {
        skipped += 1;
        continue;
      }
      for (const dirent of dirents) {
        const name = dirent.name;
        if (isJunkName(name)) continue;
        if (!opts.showHidden && isHiddenName(name)) continue;
        // Windows calls cloud-synced folders (Dropbox, OneDrive) links; lstat tells them from real links.
        let isFolder = dirent.isDirectory();
        let isFile = dirent.isFile();
        if (dirent.isSymbolicLink()) {
          const real = await fs.lstat(path.join(folder.abs, name)).catch(() => null);
          const isLink = real === null || real.isSymbolicLink();
          isFolder = !isLink && real.isDirectory();
          isFile = !isLink && real.isFile();
        }
        if (!isSafeSegment(name) || (!isFolder && !isFile)) continue;

        const rel = joinRelPath(folder.rel, name);
        if (isFolder) queue.push({ abs: path.join(folder.abs, name), rel });
        if (matchesTerms(name, terms)) {
          found.push({ rel, name, kind: kindForName(name, isFolder) });
          if (found.length >= opts.limit) {
            truncated = true;
            break;
          }
        }
      }
      if (truncated) break;
    }
  }
  if (queue.length > 0) truncated = true;

  const stated = await mapLimit(found, STAT_CONCURRENCY, async (item) => {
    try {
      const below = item.rel.slice(scope.path.length).split("/").filter(Boolean);
      const stats = await fs.stat(path.join(absRoot, ...below));
      const mtime = Number.isNaN(stats.mtime.getTime()) ? null : stats.mtime.toISOString();
      if (mtime === null) return null;
      const entry: Entry = {
        ref: { sourceId: scope.sourceId, volumeId: scope.volumeId, path: item.rel },
        name: item.name,
        kind: item.kind,
        size: item.kind === "folder" ? null : stats.size,
        mtime,
        ctime:
          stats.birthtimeMs > 0 && !Number.isNaN(stats.birthtime.getTime())
            ? stats.birthtime.toISOString()
            : null,
        fingerprint: null,
        sequence: null,
        package: null,
        offline: false,
      };
      return entry;
    } catch {
      return null;
    }
  });
  const entries = stated.filter((entry): entry is Entry => entry !== null);
  skipped += stated.length - entries.length;
  entries.sort(compareEntries({ key: "name", dir: "asc" }));

  return { dir: scope, entries, nextCursor: null, total: entries.length, skipped, truncated };
}
