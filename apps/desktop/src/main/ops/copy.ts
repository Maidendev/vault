import { SourceError, freeName } from "@maiden-vault/core";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";

// Copying files in (a drop onto a folder). Vault only ever adds: a name that
// is taken becomes "name_2", files are opened with the "never overwrite" flag,
// and links inside a dropped folder are left out rather than followed.

const MAX_FILES = 200_000;

export interface CopyItem {
  /** Where it comes from. */
  src: string;
  /** What it will be called in the destination (may differ from its name if that was taken). */
  destName: string;
  isDir: boolean;
  /** Folders inside it (relative, parents first) and files with their sizes. */
  dirs: string[];
  files: { rel: string; size: number }[];
}

export interface CopyPlan {
  destDir: string;
  items: CopyItem[];
  bytes: number;
  fileCount: number;
  /** Links and unreadable things left out. */
  skipped: number;
}

/** Is `target` the same place as `root` or somewhere inside it? */
function isWithin(root: string, target: string): boolean {
  const back = path.relative(root, target);
  return !(back === ".." || back.startsWith(`..${path.sep}`) || path.isAbsolute(back));
}

/** Everything under a folder, without following links. */
async function walk(root: string, counter: { skipped: number; count: number }) {
  const dirs: string[] = [];
  const files: { rel: string; size: number }[] = [];
  const stack: string[] = [""];
  while (stack.length > 0) {
    const rel = stack.pop() ?? "";
    let entries;
    try {
      entries = await fs.readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      counter.skipped += 1;
      continue;
    }
    for (const entry of entries) {
      const childRel = rel === "" ? entry.name : path.join(rel, entry.name);
      if (++counter.count > MAX_FILES) {
        throw new SourceError("invalid", "That's too many files to copy at once");
      }
      if (entry.isDirectory()) {
        dirs.push(childRel);
        stack.push(childRel);
      } else if (entry.isFile()) {
        const stats = await fs.stat(path.join(root, childRel)).catch(() => null);
        if (stats) files.push({ rel: childRel, size: stats.size });
        else counter.skipped += 1;
      } else {
        counter.skipped += 1; // a link, device or socket
      }
    }
  }
  dirs.sort((a, b) => a.length - b.length);
  return { dirs, files };
}

/** What copying `sources` into `destDir` would do. Reads, never writes. */
export async function planCopy(destDir: string, sources: readonly string[]): Promise<CopyPlan> {
  const taken = new Set((await fs.readdir(destDir)).map((n) => n.toLowerCase()));
  const plan: CopyPlan = { destDir, items: [], bytes: 0, fileCount: 0, skipped: 0 };
  const counter = { skipped: 0, count: 0 };
  const seen = new Set<string>();

  for (const raw of sources) {
    if (!path.isAbsolute(raw)) throw new SourceError("invalid", "That item can't be copied");
    const src = path.resolve(raw);
    if (seen.has(src.toLowerCase())) continue;
    seen.add(src.toLowerCase());

    const stats = await fs.lstat(src).catch(() => null);
    if (!stats || (!stats.isFile() && !stats.isDirectory())) {
      plan.skipped += 1; // gone, or a link
      continue;
    }
    if (stats.isDirectory()) {
      // destDir is already a real path; compare it with the folder's real path so an
      // alias (a linked parent, macOS /var, a Windows short name) can't dodge the check.
      const realSrc = await fs.realpath(src).catch(() => src);
      if (isWithin(realSrc, destDir) || isWithin(src, destDir)) {
        throw new SourceError("invalid", "A folder can't be copied into itself");
      }
    }
    const destName = freeName(path.basename(src), (n) => taken.has(n.toLowerCase()));
    taken.add(destName.toLowerCase());

    if (stats.isDirectory()) {
      const { dirs, files } = await walk(src, counter);
      plan.items.push({ src, destName, isDir: true, dirs, files });
      plan.fileCount += files.length;
      plan.bytes += files.reduce((sum, f) => sum + f.size, 0);
    } else {
      plan.items.push({
        src,
        destName,
        isDir: false,
        dirs: [],
        files: [{ rel: "", size: stats.size }],
      });
      plan.fileCount += 1;
      plan.bytes += stats.size;
    }
  }
  plan.skipped += counter.skipped;
  return plan;
}

export interface CopiedItem {
  destName: string;
  isDir: boolean;
  /** "size:mtimeMs" for a file; "dir" for a folder. */
  fingerprint: string;
}

async function copyOne(
  from: string,
  to: string,
  onBytes: (n: number) => void,
  discard: (absPath: string) => Promise<void>,
): Promise<void> {
  try {
    const reader = createReadStream(from);
    reader.on("data", (chunk) => onBytes(chunk.length));
    // "wx": fail rather than replace anything that is already there.
    await pipeline(reader, createWriteStream(to, { flags: "wx" }));
    const stats = await fs.stat(from);
    await fs.utimes(to, stats.atime, stats.mtime);
  } catch (e) {
    // A half-written copy is ours to clean up, and even then it goes to the trash, not away.
    // (EEXIST means the file there isn't ours: leave it alone.)
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") await discard(to).catch(() => {});
    throw e;
  }
}

/**
 * Do the copy. `onProgress(bytesDone, bytesTotal)` is called as data moves;
 * `onItemDone` after each top-level item finishes, so a failure part-way
 * still leaves an accurate list of what was made. `discard` moves a partial
 * file to the trash.
 */
export async function runCopy(
  plan: CopyPlan,
  hooks: {
    onProgress: (done: number, total: number) => void;
    onItemDone: (item: CopiedItem) => void;
    discard: (absPath: string) => Promise<void>;
  },
): Promise<void> {
  let done = 0;
  const onBytes = (n: number) => {
    done += n;
    hooks.onProgress(done, plan.bytes);
  };
  for (const item of plan.items) {
    const target = path.join(plan.destDir, item.destName);
    if (item.isDir) {
      await fs.mkdir(target); // not recursive: it must be new
      for (const dir of item.dirs) await fs.mkdir(path.join(target, dir), { recursive: true });
      for (const file of item.files) {
        await copyOne(
          path.join(item.src, file.rel),
          path.join(target, file.rel),
          onBytes,
          hooks.discard,
        );
      }
      hooks.onItemDone({ destName: item.destName, isDir: true, fingerprint: "dir" });
    } else {
      await copyOne(item.src, target, onBytes, hooks.discard);
      const stats = await fs.stat(target);
      hooks.onItemDone({
        destName: item.destName,
        isDir: false,
        fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}`,
      });
    }
  }
}
