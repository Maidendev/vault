import {
  SourceError,
  compareEntries,
  isHiddenName,
  isJunkName,
  isSafeSegment,
  joinRelPath,
  kindForName,
  pageWindow,
  relPathSegments,
  type Entry,
  type EntryKind,
  type EntryRef,
  type ListOptions,
  type ListPage,
} from "@maiden-vault/core";
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

// Reading folders. Read-only: nothing in this file changes a user's disk.
//
// Not here yet (later Phase 1 slices): image sequences shown as one clip,
// IMF/DCP packages, the SQLite catalog. Symlinks and junctions are left out
// and counted as skipped, so a listing never wanders off its volume.

/**
 * The absolute path for a volume-relative path, or a SourceError when the
 * path would land outside the volume. The schema already refuses "..", this
 * is the second lock.
 */
export function resolveInVolume(mountPath: string, relPath: string): string {
  const segments = relPathSegments(relPath);
  for (const segment of segments) {
    if (!isSafeSegment(segment) || (process.platform === "win32" && isWindowsTrick(segment))) {
      throw new SourceError("invalid", "That path isn't inside the drive");
    }
  }
  const abs = path.join(mountPath, ...segments);
  if (!isInside(mountPath, abs)) {
    throw new SourceError("invalid", "That path isn't inside the drive");
  }
  return abs;
}

/** Windows names that don't mean what they say: drive switches, data streams, devices, trailing dots. */
const WINDOWS_DEVICES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
function isWindowsTrick(segment: string): boolean {
  // "C:" switches drives and "name:stream" opens a data stream; Windows drops trailing
  // dots and spaces ("..." can become ".."); "CON" and "NUL.mp4" are devices, not files.
  return segment.includes(":") || /[. ]$/.test(segment) || WINDOWS_DEVICES.test(segment);
}

/** Is `target` the folder `root` or something under it? (A name like "..foo" is fine.) */
function isInside(root: string, target: string): boolean {
  const back = path.relative(root, target);
  return !(back === ".." || back.startsWith(`..${path.sep}`) || path.isAbsolute(back));
}

/**
 * Like resolveInVolume, but also follows links on disk: a junction or symlink
 * in the middle of the path that leads off the drive is refused. Use this
 * before anything reads a file or folder for the page. Returns the real path.
 */
export async function resolveRealInVolume(mountPath: string, relPath: string): Promise<string> {
  const abs = resolveInVolume(mountPath, relPath);
  try {
    const [realMount, real] = await Promise.all([fs.realpath(mountPath), fs.realpath(abs)]);
    if (!isInside(realMount, real)) {
      throw new SourceError("invalid", "That path isn't inside the drive");
    }
    return real;
  } catch (e) {
    throw toSourceError(e);
  }
}

function isoOrNull(date: Date): string | null {
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toSourceError(e: unknown): SourceError {
  if (e instanceof SourceError) return e;
  const code = typeof e === "object" && e !== null && "code" in e ? String(e.code) : "";
  if (code === "ENOENT") return new SourceError("notFound", "This folder isn't there any more");
  if (code === "ENOTDIR") return new SourceError("notFound", "That isn't a folder");
  if (code === "EACCES" || code === "EPERM") {
    return new SourceError("denied", "You don't have permission to open this folder");
  }
  return new SourceError("internal", "This folder couldn't be read");
}

/** Runs `fn` over `items`, at most `limit` at a time, keeping order. */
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

interface Candidate {
  name: string;
  kind: EntryKind;
  size: number | null;
  mtime: string;
  stats: Stats | null;
}

const STAT_CONCURRENCY = 32;

/**
 * One page of a folder: junk hidden, folders first, sorted, with name, kind,
 * size and dates. Sorting by name or kind only stats the page it returns;
 * sorting by size or date has to stat the whole folder first.
 */
export async function listDirectory(
  absDir: string,
  dir: EntryRef,
  opts: ListOptions,
): Promise<ListPage> {
  let dirents;
  try {
    dirents = await fs.readdir(absDir, { withFileTypes: true });
  } catch (e) {
    throw toSourceError(e);
  }

  let skipped = 0;
  let candidates: Candidate[] = [];
  for (const dirent of dirents) {
    const name = dirent.name;
    if (isJunkName(name)) continue;
    if (!opts.showHidden && isHiddenName(name)) continue;
    let isFolder = dirent.isDirectory();
    let isFile = dirent.isFile();
    if (dirent.isSymbolicLink()) {
      // Windows calls every "reparse point" a link here, and cloud-synced
      // folders (Dropbox, OneDrive) are reparse points although they are
      // ordinary folders. lstat tells them apart from real links and junctions,
      // which stay out so a listing never wanders off its volume.
      const real = await fs.lstat(path.join(absDir, name)).catch(() => null);
      const isLink = real === null || real.isSymbolicLink();
      isFolder = !isLink && real.isDirectory();
      isFile = !isLink && real.isFile();
    }
    if (!isSafeSegment(name) || (!isFolder && !isFile)) {
      skipped += 1;
      continue;
    }
    const kind = kindForName(name, isFolder);
    if (kind !== "folder" && opts.kinds !== null && !opts.kinds.includes(kind)) continue;
    candidates.push({ name, kind, size: null, mtime: "", stats: null });
  }

  const stat = async (c: Candidate): Promise<Candidate | null> => {
    try {
      const stats = await fs.stat(path.join(absDir, c.name));
      const mtime = isoOrNull(stats.mtime);
      if (mtime === null) return null;
      return { ...c, stats, mtime, size: c.kind === "folder" ? null : stats.size };
    } catch {
      // Gone since readdir, or no permission: leave it out and say so.
      return null;
    }
  };
  const statAll = async (list: Candidate[]) => {
    const done = await mapLimit(list, STAT_CONCURRENCY, stat);
    const kept = done.filter((c): c is Candidate => c !== null);
    skipped += done.length - kept.length;
    return kept;
  };

  const needsStatToSort = opts.sort.key === "size" || opts.sort.key === "mtime";
  if (needsStatToSort) candidates = await statAll(candidates);
  candidates.sort(compareEntries(opts.sort));

  const total = candidates.length;
  const { start, end, nextCursor } = pageWindow(total, opts.cursor, opts.limit);
  let page = candidates.slice(start, end);
  if (!needsStatToSort) page = await statAll(page);

  const entries: Entry[] = page.map((c) => ({
    ref: { sourceId: dir.sourceId, volumeId: dir.volumeId, path: joinRelPath(dir.path, c.name) },
    name: c.name,
    kind: c.kind,
    size: c.size,
    mtime: c.mtime,
    ctime: c.stats && c.stats.birthtimeMs > 0 ? isoOrNull(c.stats.birthtime) : null,
    fingerprint: null,
    sequence: null,
    package: null,
    offline: false,
  }));

  return { dir, entries, nextCursor, total, skipped };
}
