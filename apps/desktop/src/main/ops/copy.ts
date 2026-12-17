import { SourceError, freeName } from "@maiden-vault/core";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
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
export function isWithin(root: string, target: string): boolean {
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
  // A destination that doesn't exist yet (a folder about to be made) has nothing in it.
  const there = await fs.readdir(destDir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [] as string[];
    throw e;
  });
  const taken = new Set(there.map((n) => n.toLowerCase()));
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

/** Bigger reads and writes than the default 64 KB: much faster to a network drive. */
const CHUNK_BYTES = 4 * 1024 * 1024;

/** Lets a running copy be paused and resumed. A cancel wakes anyone waiting. */
export class PauseGate {
  private paused = false;
  private waiting: (() => void)[] = [];

  get isPaused(): boolean {
    return this.paused;
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
    const wake = this.waiting;
    this.waiting = [];
    for (const go of wake) go();
  }
  /** Resolves at once unless paused; then when resumed. Rejects if `signal` aborts first. */
  wait(signal?: AbortSignal): Promise<void> {
    if (!this.paused) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const go = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        this.waiting = this.waiting.filter((w) => w !== go);
        reject(signal?.reason instanceof Error ? signal.reason : new Error("cancelled"));
      };
      this.waiting.push(go);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }
}

export interface CopyHooks {
  /** Bytes that have just been written. */
  onBytes: (n: number) => void;
  /** A file is about to be copied: its path inside the item ("" for a lone file). */
  onFile?: (name: string) => void;
  /** A file has been copied and checked. */
  onFileDone?: () => void;
  /** Move a partial file or folder to the trash. */
  discard: (absPath: string) => Promise<void>;
  /** A partial item couldn't be removed and is still there. */
  onStuck?: (absPath: string) => void;
  signal?: AbortSignal;
  gate?: PauseGate;
}

export function isCancel(e: unknown): boolean {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  return code === "ABORT_ERR" || (e instanceof Error && e.name === "AbortError");
}

async function copyOne(from: string, to: string, hooks: CopyHooks): Promise<void> {
  try {
    const { gate, signal } = hooks;
    const reader = createReadStream(from, { highWaterMark: CHUNK_BYTES });
    const meter = new Transform({
      highWaterMark: CHUNK_BYTES,
      transform(chunk: Buffer, _encoding, done) {
        (gate ? gate.wait(signal) : Promise.resolve()).then(
          () => {
            hooks.onBytes(chunk.length);
            done(null, chunk);
          },
          (e: unknown) => done(e instanceof Error ? e : new Error("cancelled")),
        );
      },
    });
    // "wx": fail rather than replace anything that is already there.
    await pipeline(
      reader,
      meter,
      createWriteStream(to, { flags: "wx", highWaterMark: CHUNK_BYTES }),
      signal ? { signal } : {},
    );
    // A copy that isn't the size of the original is a failed copy, whatever the drive said.
    const [original, copy] = await Promise.all([fs.stat(from), fs.stat(to)]);
    if (copy.size !== original.size) {
      throw new SourceError("internal", `“${path.basename(from)}” didn't copy completely`);
    }
    await fs.utimes(to, original.atime, original.mtime);
  } catch (e) {
    // A half-written copy is ours to clean up, and even then it goes to the trash, not away.
    // (EEXIST means the file there isn't ours: leave it alone.)
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") {
      await hooks.discard(to).catch(() => hooks.onStuck?.(to));
    }
    throw e;
  }
}

/**
 * Copy one top-level item (a file, or a folder with everything in it) into `destDir`
 * under the name the plan chose. If it fails or is cancelled part-way, the part that
 * was made is moved to the trash and the error is thrown, so a finished item is always whole.
 */
export async function copyItem(
  item: CopyItem,
  destDir: string,
  hooks: CopyHooks,
): Promise<CopiedItem> {
  const target = path.join(destDir, item.destName);
  if (!item.isDir) {
    hooks.onFile?.(path.basename(item.src));
    await copyOne(item.src, target, hooks);
    hooks.onFileDone?.();
    const stats = await fs.stat(target);
    return {
      destName: item.destName,
      isDir: false,
      fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}`,
    };
  }
  await fs.mkdir(target); // not recursive: it must be new
  try {
    for (const dir of item.dirs) await fs.mkdir(path.join(target, dir), { recursive: true });
    for (const file of item.files) {
      hooks.onFile?.(path.basename(file.rel));
      await copyOne(path.join(item.src, file.rel), path.join(target, file.rel), hooks);
      hooks.onFileDone?.();
    }
  } catch (e) {
    await hooks.discard(target).catch(() => hooks.onStuck?.(target));
    throw e;
  }
  return { destName: item.destName, isDir: true, fingerprint: "dir" };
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
  for (const item of plan.items) {
    const made = await copyItem(item, plan.destDir, {
      onBytes: (n) => {
        done += n;
        hooks.onProgress(done, plan.bytes);
      },
      discard: hooks.discard,
    });
    hooks.onItemDone(made);
  }
}
