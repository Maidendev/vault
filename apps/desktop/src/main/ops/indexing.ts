import {
  MAX_INDEXED_FOLDERS,
  SourceError,
  baseName,
  coveringIndex,
  indexedFoldersFileSchema,
  isHiddenName,
  isJunkName,
  joinRelPath,
  kindForName,
  type CatalogEntry,
  type EntryRef,
  type IndexScan,
  type IndexedFolder,
  type IndexedFolderStatus,
  type IndexingAction,
  type Volume,
} from "@maiden-vault/core";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Catalog } from "../catalog";

// Indexed folders. Nothing on the computer is crawled until the person switches Indexing
// on for a folder or a drive, and then only that folder and what is under it. This module
// keeps the list (`indexed.json` in the app's data folder) and makes the passes over each
// indexed folder. A pass only reads names and sizes: it opens no file, follows no link,
// and changes nothing on the drive. Each file it finds is written to the catalog; files
// that are gone by the end of a full pass are dropped from it.
//
// No Electron imports: tested against real temp folders.

/** A pass stops counting here, so a whole system drive can't run for ever. */
const MAX_SCAN_ENTRIES = 5_000_000;
/** Let the rest of the app breathe after this many folders. */
const YIELD_EVERY = 25;

const CLIP_KINDS = new Set(["video", "audio", "image", "sequence"]);

export interface IndexingContext {
  platform: NodeJS.Platform;
  /** Where the list is kept; null keeps it in memory. */
  file: string | null;
  /** A folder on a connected drive, as a real path. */
  resolve(ref: EntryRef): Promise<{ volume: Volume; abs: string }>;
  /** Called when a pass ends (finished or given up), so the app can show it. */
  changed?(): void;
  /** Where each file's row is kept. Left out: passes only count. */
  catalog?: Catalog | null;
  /** A pass reached the end and the catalog now matches the folder. */
  passEnded?(folder: EntryRef): void;
  fingerprintOf(stats: { size: number; mtimeMs: number; isDirectory(): boolean }): string;
}

export interface IndexingOps {
  list(): Promise<IndexedFolderStatus[]>;
  set(folder: EntryRef, action: IndexingAction): Promise<IndexedFolderStatus[]>;
  /** Start a pass over every folder that is switched on (called once when the app starts). */
  resume(): Promise<void>;
  /** Resolves when no pass is running. For tests and a tidy quit. */
  idle(): Promise<void>;
}

const keyOf = (ref: EntryRef) => `${ref.volumeId}\n${ref.path}`;

export function createIndexingOps(ctx: IndexingContext): IndexingOps {
  const caseless = ctx.platform !== "linux";
  const same = (a: EntryRef, b: EntryRef) =>
    a.volumeId === b.volumeId &&
    (caseless ? a.path.toLowerCase() === b.path.toLowerCase() : a.path === b.path);
  let memory: IndexedFolder[] = [];
  /** The pass running for each folder: its token (dropped to cancel) and its promise. */
  const running = new Map<string, { token: object; done: Promise<void> }>();
  /** Saves happen one after another, so two passes ending together can't lose a result. */
  let saving: Promise<void> = Promise.resolve();

  async function load(): Promise<IndexedFolder[]> {
    if (ctx.file === null) return memory;
    try {
      const raw: unknown = JSON.parse(await fs.readFile(ctx.file, "utf8"));
      const parsed = indexedFoldersFileSchema.safeParse(raw);
      return parsed.success ? parsed.data.folders : [];
    } catch {
      return []; // not there yet, or damaged: nothing is indexed
    }
  }

  async function save(list: IndexedFolder[]): Promise<void> {
    if (ctx.file === null) {
      memory = list;
      return;
    }
    const body = JSON.stringify(
      indexedFoldersFileSchema.parse({ version: 1, folders: list }),
      null,
      2,
    );
    // Written beside the real file and moved into place, so a crash never leaves half a file.
    await fs.mkdir(path.dirname(ctx.file), { recursive: true });
    const temp = `${ctx.file}.${randomUUID().slice(0, 8)}.tmp`;
    await fs.writeFile(temp, body, "utf8");
    await fs.rename(temp, ctx.file);
  }

  /** Read, change and write the list as one step. */
  function update(change: (list: IndexedFolder[]) => IndexedFolder[]): Promise<void> {
    const next = saving.then(async () => save(change(await load())));
    saving = next.catch(() => undefined);
    return next;
  }

  const status = (list: IndexedFolder[]): IndexedFolderStatus[] =>
    list.map((item) => ({ ...item, scanning: running.has(keyOf(item.folder)) }));

  /**
   * One pass: count what is under the folder and write each file to the catalog.
   * Returns null if it was cancelled (the catalog then keeps what it had).
   */
  async function walk(
    folder: EntryRef,
    rootAbs: string,
    token: object,
    key: string,
  ): Promise<IndexScan | null> {
    const catalog = ctx.catalog ?? null;
    const pass = catalog?.beginPass() ?? 0;
    // A catalog that can't be written is only a cache lost: the pass still counts.
    let catalogOk = catalog !== null;
    const stack = [{ abs: rootAbs, rel: folder.path }];
    let files = 0;
    let clips = 0;
    let bytes = 0;
    let seen = 0;
    let folders = 0;
    while (stack.length > 0 && seen < MAX_SCAN_ENTRIES) {
      if (running.get(key)?.token !== token) return null;
      const dir = stack.pop() as { abs: string; rel: string };
      const dirents = await fs.readdir(dir.abs, { withFileTypes: true }).catch(() => null);
      if (dirents === null) continue; // no permission, or gone since: skipped, not fatal
      const found: CatalogEntry[] = [];
      for (const dirent of dirents) {
        const name = dirent.name;
        if (isJunkName(name) || isHiddenName(name)) continue;
        seen += 1;
        const abs = path.join(dir.abs, name);
        // lstat, never stat: a link is neither followed nor counted.
        const stats = await fs.lstat(abs).catch(() => null);
        if (stats === null || stats.isSymbolicLink()) continue;
        const rel = joinRelPath(dir.rel, name);
        if (stats.isDirectory()) {
          stack.push({ abs, rel });
        } else if (stats.isFile()) {
          const kind = kindForName(name, false);
          files += 1;
          bytes += stats.size;
          if (CLIP_KINDS.has(kind)) clips += 1;
          found.push({
            volumeId: folder.volumeId,
            path: rel,
            name,
            kind,
            size: stats.size,
            mtimeMs: Math.round(stats.mtimeMs),
            fingerprint: ctx.fingerprintOf(stats),
          });
        }
      }
      if (running.get(key)?.token !== token) return null;
      if (catalog && catalogOk) {
        try {
          catalog.upsert(found, pass);
        } catch {
          catalogOk = false;
        }
      }
      folders += 1;
      if (folders % YIELD_EVERY === 0) await new Promise<void>((r) => setImmediate(r));
    }
    if (running.get(key)?.token !== token) return null;
    // Only a pass that reached the end knows what is gone; one that hit the limit doesn't.
    if (catalog && catalogOk && stack.length === 0) {
      try {
        catalog.endPass(folder.volumeId, folder.path, pass);
        ctx.passEnded?.(folder);
      } catch {
        // the rows stay until the next full pass
      }
    }
    return { at: new Date().toISOString(), files, clips, bytes };
  }

  function start(folder: EntryRef): void {
    const key = keyOf(folder);
    const token = {};
    const done = (async () => {
      try {
        const { abs } = await ctx.resolve(folder);
        const scan = await walk(folder, abs, token, key);
        if (scan !== null) {
          await update((list) =>
            list.map((item) => (same(item.folder, folder) ? { ...item, scan } : item)),
          );
        }
      } catch {
        // The drive went away or the folder was removed: the entry stays, with its last result.
      } finally {
        if (running.get(key)?.token === token) {
          running.delete(key);
          ctx.changed?.();
        }
      }
    })();
    running.set(key, { token, done });
  }

  const cancel = (folder: EntryRef) => {
    running.delete(keyOf(folder));
  };

  async function set(folder: EntryRef, action: IndexingAction): Promise<IndexedFolderStatus[]> {
    await saving;
    const list = await load();
    const existing = list.find((item) => same(item.folder, folder)) ?? null;

    if (action === "off") {
      if (existing) cancel(existing.folder);
      await update((now) => now.filter((item) => !same(item.folder, folder)));
      if (existing) {
        try {
          ctx.catalog?.removeRoot(existing.folder.volumeId, existing.folder.path);
        } catch {
          // a row left behind is harmless: nothing reads rows outside indexed folders
        }
      }
      return status(await load());
    }

    if (action === "paused") {
      if (!existing) throw new SourceError("invalid", "Indexing isn't switched on for that folder");
      cancel(existing.folder);
      await update((now) =>
        now.map((item) => (same(item.folder, folder) ? { ...item, state: "paused" } : item)),
      );
      return status(await load());
    }

    // Switch on, or resume.
    const { volume, abs } = await ctx.resolve(folder);
    const stats = await fs.lstat(abs).catch(() => null);
    if (!stats?.isDirectory()) {
      throw new SourceError("notFound", "That folder isn't there any more");
    }
    if (existing) {
      await update((now) =>
        now.map((item) => (same(item.folder, folder) ? { ...item, state: "on" } : item)),
      );
      if (!running.has(keyOf(existing.folder))) start(existing.folder);
      return status(await load());
    }
    const above = coveringIndex(list, folder, caseless);
    if (above) {
      throw new SourceError("invalid", `This folder is already indexed as part of “${above.name}”`);
    }
    // Folders under the new one are now covered by it: one entry instead of several.
    const inside = list.filter((item) => coveringIndex([{ folder }], item.folder, caseless));
    if (list.length - inside.length >= MAX_INDEXED_FOLDERS) {
      throw new SourceError(
        "invalid",
        `Indexing can be on for ${MAX_INDEXED_FOLDERS} folders at most. Stop one first.`,
      );
    }
    for (const item of inside) cancel(item.folder);
    const added: IndexedFolder = {
      folder,
      name: folder.path === "" ? volume.name : baseName(folder.path),
      state: "on",
      addedAt: new Date().toISOString(),
      scan: null,
    };
    await update((now) => [
      ...now.filter((item) => !inside.some((i) => same(i.folder, item.folder))),
      added,
    ]);
    start(folder);
    return status(await load());
  }

  return {
    list: async () => {
      await saving;
      return status(await load());
    },
    set,
    resume: async () => {
      for (const item of await load()) {
        if (item.state === "on" && !running.has(keyOf(item.folder))) start(item.folder);
      }
    },
    idle: async () => {
      while (running.size > 0) await Promise.all([...running.values()].map((r) => r.done));
      await saving;
    },
  };
}
