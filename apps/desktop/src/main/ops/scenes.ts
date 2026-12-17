import {
  MAX_SCRIPT_ATTACHMENTS,
  MAX_SCRIPT_CHARS,
  MAX_SORT_ITEMS,
  SourceError,
  baseName,
  checkSceneFolderTemplate,
  freeName,
  isHiddenName,
  isJunkName,
  isSafeSegment,
  joinRelPath,
  parentRelPath,
  parseScript,
  planSceneFolderRows,
  planSceneSortRows,
  scriptAttachmentsFileSchema,
  scriptFormatForName,
  type EntryRef,
  type JournalEntry,
  type Notice,
  type ParsedScript,
  type SceneFolderPlan,
  type SceneFoldersPreview,
  type SceneFoldersResult,
  type SceneSortItem,
  type SceneSortPreview,
  type SceneSortResult,
  type ScriptAttachment,
  type Volume,
} from "@maiden-vault/core";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Journal } from "./journal";

// Scripts and scene folders. A script (Fountain or Final Draft) is read into scenes;
// Vault proposes one folder per scene, and then which scene folder each shot belongs in.
// Both are plans the person reads in the page. When asked to carry one out, this module
// works the plan out again from the disk as it is now and refuses a plan that no longer
// matches, so nothing is made or moved that the person didn't see.
//
// The rules are the rest of Vault's: the journal line is written first, nothing is
// replaced (a taken name gets "_2"), nothing is erased, links are never followed.
// No Electron imports: tested against real temp folders.

/** A script file bigger than this isn't read (a feature script is about 200 KB). */
const MAX_SCRIPT_BYTES = 8 * 1024 * 1024;

export interface SceneContext {
  platform: NodeJS.Platform;
  journal: Journal;
  /** Where attachments are kept (`scripts.json` in the app's data folder); null keeps them in memory. */
  attachmentsFile: string | null;
  notice(notice: Notice): void;
  /** The drive and real folder a reference points into (the item itself is not followed). */
  place(ref: EntryRef): Promise<{ volume: Volume; parentAbs: string; name: string; abs: string }>;
  /** A folder on a connected drive, as a real path. */
  resolve(ref: EntryRef): Promise<{ volume: Volume; abs: string }>;
  entry(
    id: string,
    action: JournalEntry["action"],
    status: JournalEntry["status"],
    ops: JournalEntry["ops"],
  ): JournalEntry;
  refFor(volumeId: string, relPath: string): EntryRef;
  fingerprintOf(stats: { size: number; mtimeMs: number; isDirectory(): boolean }): string;
  /** A name Vault may give a file or folder. */
  validName(name: string): boolean;
}

export interface SceneOps {
  attachments(): Promise<ScriptAttachment[]>;
  detach(folder: EntryRef): Promise<void>;
  planFolders(script: EntryRef, parent: EntryRef, template: string): Promise<SceneFoldersPreview>;
  applyFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<SceneFoldersResult>;
  planSort(parent: EntryRef, refs: EntryRef[] | null): Promise<SceneSortPreview>;
  applySort(
    parent: EntryRef,
    moves: { item: EntryRef; folder: string }[],
  ): Promise<SceneSortResult>;
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const sameRef = (a: EntryRef, b: EntryRef) =>
  a.sourceId === b.sourceId && a.volumeId === b.volumeId && a.path === b.path;

/** What is in a folder: names, and whether each is a real folder (a link counts as a file: its name is taken). */
async function namesIn(abs: string): Promise<{ name: string; isFolder: boolean }[]> {
  const dirents = await fs.readdir(abs, { withFileTypes: true });
  return Promise.all(
    dirents.map(async (dirent) => {
      let isFolder = dirent.isDirectory();
      // Windows calls cloud-synced folders (Dropbox, OneDrive) links; lstat tells them from real links.
      if (dirent.isSymbolicLink()) {
        const real = await fs.lstat(path.join(abs, dirent.name)).catch(() => null);
        isFolder = real !== null && !real.isSymbolicLink() && real.isDirectory();
      }
      return { name: dirent.name, isFolder };
    }),
  );
}

export function createSceneOps(ctx: SceneContext): SceneOps {
  const caseless = ctx.platform !== "linux";
  const norm = (p: string) => (caseless ? path.resolve(p).toLowerCase() : path.resolve(p));
  let memory: ScriptAttachment[] = [];

  async function load(): Promise<ScriptAttachment[]> {
    if (ctx.attachmentsFile === null) return memory;
    try {
      const raw: unknown = JSON.parse(await fs.readFile(ctx.attachmentsFile, "utf8"));
      const parsed = scriptAttachmentsFileSchema.safeParse(raw);
      return parsed.success ? parsed.data.attachments : [];
    } catch {
      return []; // not there yet, or damaged: no attachments
    }
  }

  async function save(list: ScriptAttachment[]): Promise<void> {
    const kept = list.slice(-MAX_SCRIPT_ATTACHMENTS);
    if (ctx.attachmentsFile === null) {
      memory = kept;
      return;
    }
    const body = JSON.stringify(
      scriptAttachmentsFileSchema.parse({ version: 1, attachments: kept }),
      null,
      2,
    );
    // Written beside the real file and moved into place, so a crash never leaves half a file.
    await fs.mkdir(path.dirname(ctx.attachmentsFile), { recursive: true });
    const temp = `${ctx.attachmentsFile}.${randomUUID().slice(0, 8)}.tmp`;
    await fs.writeFile(temp, body, "utf8");
    await fs.rename(temp, ctx.attachmentsFile);
  }

  /** The script's text, read into scenes. Only a plain .fountain or .fdx file is opened. */
  async function readScript(ref: EntryRef): Promise<ParsedScript> {
    const format = scriptFormatForName(baseName(ref.path));
    if (format === null) {
      throw new SourceError(
        "invalid",
        "Maiden Vault reads Fountain (.fountain) and Final Draft (.fdx) scripts.",
      );
    }
    const { abs, name } = await ctx.place(ref);
    const stats = await fs.lstat(abs).catch(() => null);
    if (!stats) throw new SourceError("notFound", `The script “${name}” isn't there any more`);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw new SourceError("invalid", `“${name}” isn't a file`);
    }
    if (stats.size > MAX_SCRIPT_BYTES) {
      throw new SourceError("invalid", `“${name}” is too large to be a script`);
    }
    const bytes = await fs.readFile(abs);
    // Some Windows editors save UTF-16; everything else is read as UTF-8.
    const text =
      bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le") : bytes.toString("utf8");
    return parseScript(text.slice(0, MAX_SCRIPT_CHARS), format);
  }

  async function folderAt(ref: EntryRef): Promise<{ volume: Volume; abs: string }> {
    const at = await ctx.resolve(ref);
    if (!(await fs.lstat(at.abs).catch(() => null))?.isDirectory()) {
      throw new SourceError("notFound", "That folder isn't there any more");
    }
    return at;
  }

  async function planFolders(
    script: EntryRef,
    parent: EntryRef,
    template: string,
  ): Promise<SceneFoldersPreview> {
    const problem = checkSceneFolderTemplate(template);
    if (problem !== null) throw new SourceError("invalid", problem);
    const parsed = await readScript(script);
    const { abs } = await folderAt(parent);
    return {
      title: parsed.script.title,
      sceneCount: parsed.script.scenes.length,
      warnings: parsed.warnings,
      plan: {
        parent,
        rows: planSceneFolderRows(parsed.script.scenes, template, await namesIn(abs)),
      },
    };
  }

  async function applyFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<SceneFoldersResult> {
    const { volume, abs: parentAbs } = await folderAt(plan.parent);
    if (volume.readOnly) throw new SourceError("denied", "That drive is read-only");

    // Worked out again from the script and the folder as they are now. If that isn't
    // what the person was shown, nothing is made.
    const fresh = await planFolders(script, plan.parent, template);
    if (JSON.stringify(fresh.plan.rows) !== JSON.stringify(plan.rows)) {
      throw new SourceError(
        "invalid",
        "The script or the folder changed since the list was made. Look at the list again.",
      );
    }
    const todo = fresh.plan.rows.filter((row) => row.status === "create");
    for (const row of todo) {
      if (!ctx.validName(row.name)) {
        throw new SourceError("invalid", `“${row.name}” isn't a name a folder can have`);
      }
    }
    const existing = fresh.plan.rows.filter((row) => row.status === "exists").length;
    const refOf = (name: string) =>
      ctx.refFor(plan.parent.volumeId, joinRelPath(plan.parent.path, name));

    const done: JournalEntry["ops"] = [];
    if (todo.length > 0) {
      const id = randomUUID();
      // Written before anything happens.
      await ctx.journal.append(
        ctx.entry(
          id,
          "create",
          "planned",
          todo.map((row) => ({ from: null, to: refOf(row.name), fingerprint: null })),
        ),
      );
      try {
        for (const row of todo) {
          await fs.mkdir(path.join(parentAbs, row.name));
          done.push({ from: null, to: refOf(row.name), fingerprint: "dir" });
        }
      } catch {
        // Whatever was made stays, is recorded, and can be undone.
        await ctx.journal
          .append(ctx.entry(id, "create", done.length > 0 ? "done" : "failed", done))
          .catch(() => {});
        const message =
          done.length > 0
            ? `Making folders stopped after ${plural(done.length, "folder", "folders")}. Is the drive full or disconnected?`
            : "No folders were made. Is the drive full, disconnected or protected?";
        ctx.notice({ text: message, tone: "error", refresh: true });
        throw new SourceError("internal", message);
      }
      await ctx.journal.append(ctx.entry(id, "create", "done", done));
    }

    // The folder now belongs to this script, so its shots can be sorted later.
    const others = (await load()).filter((a) => !sameRef(a.folder, plan.parent));
    await save([
      ...others,
      {
        folder: plan.parent,
        script,
        template,
        title: fresh.title,
        sceneCount: fresh.sceneCount,
        attachedAt: new Date().toISOString(),
      },
    ]);
    ctx.notice({
      text:
        done.length > 0
          ? `Made ${plural(done.length, "scene folder", "scene folders")}` +
            (existing > 0 ? `; ${existing.toLocaleString("en-US")} were already there` : "")
          : "Every scene folder was already there. The script is attached.",
      tone: "done",
      refresh: true,
    });
    return { created: done.length, existing };
  }

  async function planSort(parent: EntryRef, refs: EntryRef[] | null): Promise<SceneSortPreview> {
    const attachment = (await load()).find((a) => sameRef(a.folder, parent));
    if (!attachment) {
      throw new SourceError("invalid", "No script is attached to this folder yet.");
    }
    const { abs: parentAbs } = await folderAt(parent);
    const parsed = await readScript(attachment.script);
    const names = await namesIn(parentAbs);
    const rows = planSceneFolderRows(parsed.script.scenes, attachment.template, names);
    const folderOf = new Map(
      rows.filter((row) => row.status === "exists").map((row) => [row.sceneIndex, row.name]),
    );
    const sceneFolders = new Set(rows.map((row) => row.name.toLowerCase()));

    const items: SceneSortItem[] = [];
    const unplaced: SceneSortPreview["unplaced"] = [];
    if (refs === null) {
      // Every loose file in the folder, apart from the script itself and OS clutter.
      for (const entry of names) {
        if (entry.isFolder || isJunkName(entry.name) || isHiddenName(entry.name)) continue;
        if (!isSafeSegment(entry.name)) continue;
        const ref = ctx.refFor(parent.volumeId, joinRelPath(parent.path, entry.name));
        if (sameRef(ref, attachment.script)) continue;
        items.push({ ref, name: entry.name, isFolder: false });
      }
    } else {
      const seen = new Set<string>();
      for (const ref of refs) {
        const key = `${ref.volumeId}\n${ref.path}`;
        if (seen.has(key) || sameRef(ref, attachment.script) || sameRef(ref, parent)) continue;
        seen.add(key);
        if (ref.volumeId !== parent.volumeId || ref.sourceId !== parent.sourceId) {
          unplaced.push({
            item: ref,
            reason: "It is on another drive. Use Collect, or Cut and Paste, to bring it over.",
          });
          continue;
        }
        const isSceneFolder =
          parentRelPath(ref.path) === parent.path &&
          sceneFolders.has(baseName(ref.path).toLowerCase());
        if (isSceneFolder) continue;
        const stats = await ctx
          .place(ref)
          .then((at) => fs.lstat(at.abs))
          .catch(() => null);
        if (!stats) {
          unplaced.push({ item: ref, reason: "It isn't there any more." });
          continue;
        }
        if (stats.isSymbolicLink()) {
          unplaced.push({ item: ref, reason: "Links are left where they are." });
          continue;
        }
        items.push({ ref, name: baseName(ref.path), isFolder: stats.isDirectory() });
      }
    }
    if (items.length > MAX_SORT_ITEMS) {
      throw new SourceError(
        "invalid",
        `There are more than ${MAX_SORT_ITEMS.toLocaleString("en-US")} files here. Select some of them and sort those.`,
      );
    }

    const planned = planSceneSortRows(items, parsed.script.scenes, folderOf);
    const moves: SceneSortPreview["moves"] = [];
    for (const move of planned.moves) {
      if (parentRelPath(move.item.path) === joinRelPath(parent.path, move.folder)) {
        unplaced.push({ item: move.item, reason: "It is already in its scene folder." });
      } else moves.push(move);
    }
    return {
      parent,
      moves,
      unplaced: [...planned.unplaced, ...unplaced].slice(0, MAX_SORT_ITEMS),
      missingFolders: rows.filter((row) => row.status !== "exists").length,
    };
  }

  return {
    attachments: load,

    async detach(folder) {
      await save((await load()).filter((a) => !sameRef(a.folder, folder)));
    },

    planFolders,
    applyFolders,
    planSort,

    async applySort(parent, moves) {
      const { volume, abs: parentAbs } = await folderAt(parent);
      if (volume.readOnly) throw new SourceError("denied", "That drive is read-only");

      // Only what a fresh plan would also propose is carried out: the page can leave rows
      // out (the person unticked them) but can't add a move or change where one goes.
      const fresh = await planSort(
        parent,
        moves.map((m) => m.item),
      );
      const proposed = new Map(fresh.moves.map((m) => [`${m.item.path}`, m.folder]));

      // Every row is checked before the first file is touched.
      const jobs: { from: EntryRef; to: EntryRef; fromAbs: string; toAbs: string }[] = [];
      const takenIn = new Map<string, Set<string>>();
      let renamed = 0;
      const seen = new Set<string>();
      for (const move of moves) {
        if (seen.has(move.item.path)) continue;
        seen.add(move.item.path);
        if (proposed.get(move.item.path) !== move.folder) {
          throw new SourceError(
            "invalid",
            "The folder or the script changed since the list was made. Look at the list again.",
          );
        }
        const folderAbs = path.join(parentAbs, move.folder);
        const folderStats = await fs.lstat(folderAbs).catch(() => null);
        if (!folderStats?.isDirectory() || folderStats.isSymbolicLink()) {
          throw new SourceError("notFound", `The scene folder “${move.folder}” isn't there`);
        }
        const { abs: fromAbs, name } = await ctx.place(move.item);
        const stats = await fs.lstat(fromAbs).catch(() => null);
        if (!stats) throw new SourceError("notFound", `“${name}” isn't there any more`);
        if (stats.isSymbolicLink() || !stats.isFile()) {
          throw new SourceError("invalid", `“${name}” isn't a file`);
        }
        let taken = takenIn.get(norm(folderAbs));
        if (!taken) {
          taken = new Set((await fs.readdir(folderAbs)).map((n) => n.toLowerCase()));
          takenIn.set(norm(folderAbs), taken);
        }
        const claimed = taken;
        const finalName = freeName(name, (candidate) => claimed.has(candidate.toLowerCase()));
        claimed.add(finalName.toLowerCase());
        if (finalName !== name) renamed += 1;
        jobs.push({
          from: move.item,
          to: ctx.refFor(
            parent.volumeId,
            joinRelPath(joinRelPath(parent.path, move.folder), finalName),
          ),
          fromAbs,
          toAbs: path.join(folderAbs, finalName),
        });
      }
      if (jobs.length === 0) throw new SourceError("invalid", "There is nothing to move");

      const id = randomUUID();
      // Written before anything happens.
      await ctx.journal.append(
        ctx.entry(
          id,
          "move",
          "planned",
          jobs.map((j) => ({ from: j.from, to: j.to, fingerprint: null })),
        ),
      );
      const done: JournalEntry["ops"] = [];
      try {
        for (const job of jobs) {
          // Never onto something that appeared meanwhile.
          if (await fs.lstat(job.toAbs).catch(() => null)) {
            throw new SourceError("invalid", "A file appeared in a scene folder meanwhile");
          }
          await fs.rename(job.fromAbs, job.toAbs);
          const stats = await fs.lstat(job.toAbs).catch(() => null);
          done.push({
            from: job.from,
            to: job.to,
            fingerprint: stats === null ? null : ctx.fingerprintOf(stats),
          });
        }
      } catch {
        // Whatever was moved stays, is recorded, and can be undone.
        await ctx.journal
          .append(ctx.entry(id, "move", done.length > 0 ? "done" : "failed", done))
          .catch(() => {});
        const message =
          done.length > 0
            ? `Sorting stopped after ${plural(done.length, "item", "items")}; the rest are where they were. A file may be open in another program.`
            : "Nothing was moved. A file may be open in another program.";
        ctx.notice({ text: message, tone: "error", refresh: true });
        throw new SourceError("internal", message);
      }
      await ctx.journal.append(ctx.entry(id, "move", "done", done));
      const folders = new Set(jobs.map((j) => path.dirname(j.toAbs))).size;
      ctx.notice({
        text: `Moved ${plural(done.length, "item", "items")} into ${plural(folders, "scene folder", "scene folders")}`,
        tone: "done",
        refresh: true,
      });
      return { moved: done.length, renamed };
    },
  };
}
