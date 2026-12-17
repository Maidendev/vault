import {
  MAX_NAME_BYTES,
  SourceError,
  baseName,
  formatBytes,
  freeName,
  isProgramName,
  isReservedWindowsName,
  isSafeSegment,
  joinRelPath,
  parentRelPath,
  planRename as planRenameRows,
  sanitizeStem,
  splitExt,
  utf8ByteLength,
  zipNameFor,
  type EntryRef,
  type IndexedFolderStatus,
  type IndexingAction,
  type JournalEntry,
  type Notice,
  type OpenWithApp,
  type RenameItem,
  type RenamePlan,
  type RenamePlanRow,
  type RenameRule,
  type SceneFolderPlan,
  type SceneFoldersPreview,
  type SceneFoldersResult,
  type SceneSortPreview,
  type SceneSortResult,
  type ScriptAttachment,
  type TransferMode,
  type TransferProgress,
  type Volume,
} from "@maiden-vault/core";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Catalog } from "../catalog";
import type { ContentHooks } from "../content/service";
import { resolveRealInVolume } from "../fs/list";
import { locateAbsolutePath } from "../fs/locate";
import { archiveCommand, runArchive, type ArchiveCommand } from "./compress";
import { planCopy, runCopy, type CopiedItem } from "./copy";
import { createIndexingOps } from "./indexing";
import type { Journal } from "./journal";
import { createSceneOps } from "./scenes";
import { createTransferOps } from "./transfer";
import {
  isInterpreter,
  launch,
  launchCommand,
  listApps,
  windowsChooser,
  type AppHandler,
} from "./openwith";

// What Vault does to files on request: open them, zip them, copy dropped files
// in, and undo the last of those. Everything that changes the disk follows the
// same rules: a plan the person has seen (a menu label or a confirmation), a
// journal line written first, nothing replaced, nothing deleted (undo moves to
// the trash). No Electron imports here: the dialogs, the trash and the
// notifications are passed in, so this is tested against a real temp folder.

const LOCAL = "local";
const APP_LIST_TTL_MS = 60_000;
const PROGRESS_EVERY_MS = 250;

export interface FileOpsDeps {
  platform: NodeJS.Platform;
  volumes: { list(): Promise<Volume[]>; find(id: string): Volume | null };
  journal: Journal;
  /** Ask the person; true means go ahead. */
  confirm(question: {
    message: string;
    detail: string;
    accept: string;
    /** Makes Cancel the default button (for deleting). */
    danger?: boolean;
  }): Promise<boolean>;
  /** How a copy, move or delete is going; about four times a second. */
  progress?: (progress: TransferProgress) => void;
  /** Replaceable in tests, which only have one disk. */
  sameDrive?: (folderA: string, folderB: string) => Promise<boolean>;
  /** Move to the OS trash. */
  trash(absPath: string): Promise<void>;
  /** The default app. Resolves to "" on success or an error message. */
  openDefault(absPath: string): Promise<string>;
  /** macOS: let the person pick an app bundle; null if they cancel. */
  chooseMacApp(): Promise<string | null>;
  notify(notice: Notice): void;
  /** Replaceable in tests. */
  listApps?: (filePath: string, platform: NodeJS.Platform) => Promise<AppHandler[]>;
  launch?: typeof launch;
  archive?: (command: ArchiveCommand) => Promise<void>;
  /** Where script attachments are kept (`scripts.json` in the app's data folder). Left out: kept in memory. */
  scriptsFile?: string | null;
  /** Where the list of indexed folders is kept (`indexed.json` in the app's data folder). Left out: kept in memory. */
  indexFile?: string | null;
  /** The catalog passes write each file's row to (`catalog.db`). Left out: passes only count. */
  catalog?: Catalog | null;
  /** A pass over an indexed folder ended: the page should ask for the list again. */
  indexingChanged?: () => void;
  /** Content search, told when a folder's files change so stored copies don't outlive them. */
  content?: ContentHooks | null;
}

export interface FileOps {
  open(ref: EntryRef): Promise<void>;
  openWithList(ref: EntryRef): Promise<OpenWithApp[]>;
  openWith(ref: EntryRef, appId: string): Promise<void>;
  chooseApp(ref: EntryRef): Promise<void>;
  compress(refs: EntryRef[]): Promise<EntryRef>;
  copyIn(
    dest: EntryRef,
    paths: string[],
  ): Promise<{ status: "copied" | "cancelled"; count: number }>;
  /**
   * Copy or move items into a folder, from any drive to any drive. Asks the person first,
   * reports progress, and can be paused or cancelled through `controlTransfer`.
   */
  transfer(
    refs: EntryRef[],
    dest: EntryRef,
    mode: TransferMode,
  ): Promise<{ status: "done" | "cancelled"; count: number }>;
  /** Delete: moves the items to the Recycle Bin / Trash, after the person confirms. */
  trashItems(refs: EntryRef[]): Promise<{ status: "trashed" | "cancelled"; count: number }>;
  controlTransfer(id: string, action: "pause" | "resume" | "cancel"): void;
  /**
   * Collect: copy or move items into a new folder inside `parent`. The folder is made only
   * after the person agrees; a taken name gets "_2". `folder` is null when nothing was made.
   */
  collect(
    refs: EntryRef[],
    parent: EntryRef,
    name: string,
    mode: TransferMode,
  ): Promise<{ status: "done" | "cancelled"; count: number; folder: EntryRef | null }>;
  /** The folders and drives Indexing is switched on for. */
  listIndexedFolders(): Promise<IndexedFolderStatus[]>;
  /** Switch Indexing on, pause it or stop it for one folder or drive. Touches no files. */
  setIndexing(folder: EntryRef, action: IndexingAction): Promise<IndexedFolderStatus[]>;
  /** Start a pass over every folder that is switched on. Called once when the app starts. */
  resumeIndexing(): Promise<void>;
  /** Resolves when no pass is running. */
  indexingIdle(): Promise<void>;
  /** The scripts attached to folders. */
  listScriptAttachments(): Promise<ScriptAttachment[]>;
  /** Forget which script a folder belongs to. Touches no files. */
  detachScript(folder: EntryRef): Promise<void>;
  /** One folder per scene of a script: what would be made. Reads; changes nothing. */
  planSceneFolders(
    script: EntryRef,
    parent: EntryRef,
    template: string,
  ): Promise<SceneFoldersPreview>;
  /** Makes the scene folders of a plan the person has seen, and attaches the script to the folder. */
  applySceneFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<SceneFoldersResult>;
  /** Which scene folder each item belongs in, with the reason. Reads; changes nothing. */
  planSceneSort(parent: EntryRef, refs: EntryRef[] | null): Promise<SceneSortPreview>;
  /** Moves the rows the person left ticked into their scene folders. */
  applySceneSort(
    parent: EntryRef,
    moves: { item: EntryRef; folder: string }[],
  ): Promise<SceneSortResult>;
  /** What a batch rename would do. Reads folder names; changes nothing. */
  planRename(refs: EntryRef[], rule: RenameRule): Promise<RenamePlan>;
  /** Carries out the rows of a plan the person has seen. All rows are checked before the first change. */
  applyRename(rows: RenamePlanRow[]): Promise<JournalEntry>;
  undoLast(): Promise<{ status: "undone" | "nothing" | "cancelled"; count: number }>;
}

/** A name Vault may give a file: one safe segment, nothing Windows would change or refuse. */
function isValidNewName(name: string): boolean {
  if (!isSafeSegment(name) || sanitizeStem(name) !== name) return false;
  if (isReservedWindowsName(splitExt(name).stem)) return false;
  return utf8ByteLength(name) <= MAX_NAME_BYTES;
}

const lower = (names: string[]) => new Set(names.map((n) => n.toLowerCase()));
const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function createFileOps(deps: FileOpsDeps): FileOps {
  const find = deps.listApps ?? listApps;
  const start = deps.launch ?? launch;
  const archive = deps.archive ?? runArchive;
  const trashName = deps.platform === "win32" ? "Recycle Bin" : "Trash";
  const appCache = new Map<string, { at: number; apps: AppHandler[] }>();

  async function resolve(ref: EntryRef): Promise<{ volume: Volume; abs: string }> {
    if (ref.sourceId !== LOCAL) throw new SourceError("invalid", "Not a local item");
    await deps.volumes.list();
    const volume = deps.volumes.find(ref.volumeId);
    if (!volume) throw new SourceError("offline", "This drive is no longer connected");
    return { volume, abs: await resolveRealInVolume(volume.mountPath, ref.path) };
  }

  const entry = (
    id: string,
    action: JournalEntry["action"],
    status: JournalEntry["status"],
    ops: JournalEntry["ops"],
    undoneAt: string | null = null,
  ): JournalEntry => ({
    id,
    at: new Date().toISOString(),
    by: null,
    action,
    status,
    ops,
    undoneAt,
  });

  /** A plain file that isn't a program: the only thing Open and Open with will touch. */
  async function openableFile(ref: EntryRef): Promise<string> {
    const { abs } = await resolve(ref);
    const stats = await fs.lstat(abs).catch(() => null);
    if (!stats?.isFile()) throw new SourceError("invalid", "Only files can be opened this way");
    if (isProgramName(path.basename(abs)) || isProgramName(path.basename(ref.path))) {
      throw new SourceError(
        "denied",
        "Maiden Vault doesn't run programs. Use Show in File Explorer instead.",
      );
    }
    return abs;
  }

  async function appsFor(abs: string): Promise<AppHandler[]> {
    const key = path.extname(abs).toLowerCase();
    const hit = appCache.get(key);
    if (hit && Date.now() - hit.at < APP_LIST_TTL_MS) return hit.apps;
    const apps = await find(abs, deps.platform);
    appCache.set(key, { at: Date.now(), apps });
    return apps;
  }

  const refFor = (volumeId: string, relPath: string): EntryRef => ({
    sourceId: LOCAL,
    volumeId,
    path: relPath,
  });

  /**
   * Where an item sits: its drive, its folder (resolved, so a link leading off the
   * drive is refused) and its own path. The item itself is not resolved, so a link
   * is renamed as a link, never followed.
   */
  async function place(ref: EntryRef) {
    if (ref.sourceId !== LOCAL) throw new SourceError("invalid", "Not a local item");
    if (ref.path === "") throw new SourceError("invalid", "A drive can't be renamed here");
    await deps.volumes.list();
    const volume = deps.volumes.find(ref.volumeId);
    if (!volume) throw new SourceError("offline", "This drive is no longer connected");
    const parentAbs = await resolveRealInVolume(volume.mountPath, parentRelPath(ref.path));
    const name = baseName(ref.path);
    return { volume, parentAbs, name, abs: path.join(parentAbs, name) };
  }

  const refKey = (ref: EntryRef) => `${ref.volumeId}\n${ref.path}`;
  const fingerprintOf = (stats: { size: number; mtimeMs: number; isDirectory(): boolean }) =>
    stats.isDirectory() ? "dir" : `${stats.size}:${Math.round(stats.mtimeMs)}`;

  const transfers = createTransferOps({
    platform: deps.platform,
    journal: deps.journal,
    confirm: (q) => deps.confirm(q),
    trash: (absPath) => deps.trash(absPath),
    progress: (p) => deps.progress?.(p),
    notice: (n) => deps.notify(n),
    place,
    resolve,
    entry,
    refFor,
    fingerprintOf,
    sameDrive: deps.sameDrive,
  });

  const indexing = createIndexingOps({
    platform: deps.platform,
    file: deps.indexFile ?? null,
    resolve,
    changed: () => deps.indexingChanged?.(),
    catalog: deps.catalog ?? null,
    passEnded: (folder) => deps.content?.passEnded(folder),
    fingerprintOf,
  });

  const scenes = createSceneOps({
    platform: deps.platform,
    journal: deps.journal,
    attachmentsFile: deps.scriptsFile ?? null,
    notice: (n) => deps.notify(n),
    place,
    resolve,
    entry,
    refFor,
    fingerprintOf,
    validName: isValidNewName,
  });

  /**
   * A change Vault can't take back by itself (items in the Recycle Bin, a move between
   * drives). Said plainly, and marked as handled so the next Undo reaches the change before it.
   */
  async function explainNoUndo(last: JournalEntry, text: string) {
    await deps.journal.append({
      ...last,
      at: new Date().toISOString(),
      undoneAt: new Date().toISOString(),
    });
    deps.notify({ text, tone: "done", refresh: false });
    return { status: "nothing" as const, count: 0 };
  }

  /** Put renamed or moved items back where they were, for the ones that haven't changed since. */
  async function undoRename(last: JournalEntry) {
    const noun = last.action === "move" ? "move" : "rename";
    const backs: { fromAbs: string; toAbs: string; from: string; to: string }[] = [];
    let changed = 0;
    for (const op of last.ops) {
      if (!op.from || !op.to) continue;
      try {
        const now = await place(op.to);
        const was = await place(op.from);
        const stats = await fs.lstat(now.abs).catch(() => null);
        if (!stats) {
          changed += 1;
          continue;
        }
        const unchanged = op.fingerprint === null || op.fingerprint === fingerprintOf(stats);
        // The old name must be free. On a drive that ignores case, a name that differs
        // only in case is the same file, which is fine; anywhere else it would be a different file.
        const other = await fs.lstat(was.abs).catch(() => null);
        const sameFile =
          other !== null &&
          now.name.toLowerCase() === was.name.toLowerCase() &&
          other.ino !== 0 &&
          other.ino === stats.ino &&
          other.dev === stats.dev;
        if (unchanged && (other === null || sameFile)) {
          backs.push({ fromAbs: now.abs, toAbs: was.abs, from: now.name, to: was.name });
        } else changed += 1;
      } catch {
        changed += 1; // drive not connected, or the path no longer resolves
      }
    }

    const approved = await deps.confirm({
      message: `Undo the last ${noun}?`,
      detail: [
        backs.length > 0
          ? `${noun === "move" ? "These will go back where they were" : "These will get their old names back"}:\n${backs
              .slice(0, 8)
              .map((b) => `• ${b.from} → ${b.to}`)
              .join("\n")}${backs.length > 8 ? `\n…and ${backs.length - 8} more` : ""}`
          : "There is nothing left to rename back.",
        changed > 0
          ? `${plural(changed, "item", "items")} changed since, was renamed again or can't be reached, so ${changed === 1 ? "it is" : "they are"} left alone.`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      accept: `Undo ${noun}`,
    });
    if (!approved) return { status: "cancelled" as const, count: 0 };

    await deps.journal.append({
      ...last,
      at: new Date().toISOString(),
      undoneAt: new Date().toISOString(),
    });
    let restored = 0;
    for (const back of backs) {
      try {
        await fs.rename(back.fromAbs, back.toAbs);
        restored += 1;
      } catch {
        changed += 1;
      }
    }
    deps.notify({
      text:
        (noun === "move"
          ? `Put ${plural(restored, "item", "items")} back`
          : `Restored ${plural(restored, "name", "names")}`) +
        (changed > 0 ? `; ${changed} left alone` : ""),
      tone: changed > 0 ? "error" : "done",
      refresh: true,
    });
    return { status: "undone" as const, count: restored };
  }

  /** Progress text no more than four times a second. */
  function progressReporter(label: string) {
    let last = 0;
    return (done: number, total: number) => {
      const now = Date.now();
      if (now - last < PROGRESS_EVERY_MS) return;
      last = now;
      const percent = total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : 0;
      deps.notify({ text: `${label} ${percent}%`, tone: "progress", refresh: false });
    };
  }

  return {
    async open(ref) {
      const abs = await openableFile(ref);
      if ((await deps.openDefault(abs)) !== "") {
        throw new SourceError("internal", "This file couldn't be opened");
      }
    },

    async openWithList(ref) {
      const abs = await openableFile(ref);
      return (await appsFor(abs)).map((app) => ({ id: app.path, name: app.name }));
    },

    async openWith(ref, appId) {
      const abs = await openableFile(ref);
      const wanted = deps.platform === "win32" ? appId.toLowerCase() : appId;
      const app = (await appsFor(abs)).find(
        (a) => (deps.platform === "win32" ? a.path.toLowerCase() : a.path) === wanted,
      );
      // Only a program this module listed for this kind of file is ever started.
      if (!app) throw new SourceError("invalid", "That app isn't available for this file");
      await start(launchCommand(deps.platform, app.path, abs));
    },

    async chooseApp(ref) {
      const abs = await openableFile(ref);
      if (deps.platform === "win32") {
        await start(windowsChooser(abs));
        return;
      }
      if (deps.platform === "darwin") {
        const app = await deps.chooseMacApp();
        if (app === null) return;
        const isBundle =
          app.endsWith(".app") && (await fs.stat(app).catch(() => null))?.isDirectory();
        if (!isBundle || isInterpreter(app, "darwin")) {
          throw new SourceError("invalid", "That isn't an app Maiden Vault can open files with");
        }
        await start(launchCommand("darwin", app, abs));
        return;
      }
      throw new SourceError(
        "notImplemented",
        "Choosing a program isn't available on this system yet",
      );
    },

    async compress(refs) {
      const first = refs[0];
      if (!first) throw new SourceError("invalid", "Nothing to zip");
      const folderRel = parentRelPath(first.path);
      if (refs.some((r) => r.volumeId !== first.volumeId || parentRelPath(r.path) !== folderRel)) {
        throw new SourceError("invalid", "Zip items from one folder at a time");
      }
      const resolved = await Promise.all(refs.map(resolve));
      const volume = resolved[0]?.volume;
      if (!volume) throw new SourceError("invalid", "Nothing to zip");
      if (volume.readOnly) throw new SourceError("denied", "This drive is read-only");

      const parentAbs = path.dirname(resolved[0]?.abs ?? "");
      if (resolved.some((r) => path.dirname(r.abs).toLowerCase() !== parentAbs.toLowerCase())) {
        throw new SourceError("invalid", "Zip items from one folder at a time");
      }
      const sources = await Promise.all(
        resolved.map(async (r) => {
          const stats = await fs.lstat(r.abs).catch(() => null);
          if (!stats) throw new SourceError("notFound", "That item isn't there any more");
          return { name: path.basename(r.abs), isFolder: stats.isDirectory() };
        }),
      );

      const planned = freeName(
        zipNameFor(sources, path.basename(parentAbs)),
        (
          (taken) => (n: string) =>
            taken.has(n.toLowerCase())
        )(lower(await fs.readdir(parentAbs))),
      );
      const id = randomUUID();
      const plannedRef = refFor(first.volumeId, joinRelPath(folderRel, planned));
      // Written before anything happens.
      await deps.journal.append(
        entry(id, "create", "planned", [{ from: first, to: plannedRef, fingerprint: null }]),
      );
      deps.notify({ text: `Compressing to “${planned}”…`, tone: "progress", refresh: false });

      // Built under a hidden temporary name, then moved into place, so a half-made zip never wears the real name.
      const temp = path.join(parentAbs, `.vault-${id.slice(0, 8)}.zip`);
      try {
        await archive(
          archiveCommand(
            deps.platform,
            temp,
            parentAbs,
            sources.map((s) => s.name),
          ),
        );
        // Choose the name again now, in case something with that name appeared meanwhile.
        const nowTaken = lower(await fs.readdir(parentAbs));
        const finalName = freeName(planned, (n) => nowTaken.has(n.toLowerCase()));
        const finalAbs = path.join(parentAbs, finalName);
        await fs.rename(temp, finalAbs);
        const stats = await fs.stat(finalAbs);
        const finalRef = refFor(first.volumeId, joinRelPath(folderRel, finalName));
        await deps.journal.append(
          entry(id, "create", "done", [
            {
              from: first,
              to: finalRef,
              fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}`,
            },
          ]),
        );
        deps.notify({
          text: `Created “${finalName}” (${formatBytes(stats.size)})`,
          tone: "done",
          refresh: true,
        });
        return finalRef;
      } catch (e) {
        if (
          await fs.lstat(temp).then(
            () => true,
            () => false,
          )
        )
          await deps.trash(temp).catch(() => {});
        await deps.journal
          .append(entry(id, "create", "failed", [{ from: first, to: null, fingerprint: null }]))
          .catch(() => {});
        deps.notify({ text: "The zip couldn't be made.", tone: "error", refresh: true });
        throw e;
      }
    },

    async copyIn(dest, paths) {
      const { volume, abs: destAbs } = await resolve(dest);
      if (volume.readOnly) throw new SourceError("denied", "This drive is read-only");
      if (!(await fs.lstat(destAbs).catch(() => null))?.isDirectory()) {
        throw new SourceError("invalid", "Drop files onto a folder");
      }
      const plan = await planCopy(destAbs, paths);
      if (plan.items.length === 0)
        throw new SourceError("invalid", "There was nothing there to copy");

      // The plan the person approves: what, from where, to where, under what name.
      const folderName = path.basename(destAbs) || volume.name;
      const shown = plan.items.slice(0, 8).map((item) => {
        const original = path.basename(item.src);
        return item.destName === original
          ? `• ${original}`
          : `• ${original} → saved as ${item.destName} (that name is taken)`;
      });
      if (plan.items.length > 8)
        shown.push(`…and ${plural(plan.items.length - 8, "more item", "more items")}`);
      const detail = [
        shown.join("\n"),
        `${plural(plan.fileCount, "file", "files")}, ${formatBytes(plan.bytes)}.`,
        plan.skipped > 0
          ? `${plural(plan.skipped, "link or unreadable item", "links or unreadable items")} will be left out.`
          : "",
        "Nothing is replaced. You can undo this from File ▸ Undo Last File Change.",
      ]
        .filter(Boolean)
        .join("\n\n");
      const approved = await deps.confirm({
        message: `Copy ${plural(plan.items.length, "item", "items")} into “${folderName}”?`,
        detail,
        accept: "Copy",
      });
      if (!approved) return { status: "cancelled", count: 0 };

      const volumes = await deps.volumes.list();
      const toRef = (name: string) => refFor(dest.volumeId, joinRelPath(dest.path, name));
      const fromRef = (src: string): EntryRef | null => {
        const place = locateAbsolutePath(volumes, src, deps.platform);
        return place ? refFor(place.volumeId, place.path) : null;
      };
      const id = randomUUID();
      await deps.journal.append(
        entry(
          id,
          "copy",
          "planned",
          plan.items.map((item) => ({
            from: fromRef(item.src),
            to: toRef(item.destName),
            fingerprint: null,
          })),
        ),
      );

      const made: CopiedItem[] = [];
      const report = progressReporter(`Copying into “${folderName}”…`);
      try {
        await runCopy(plan, {
          onProgress: report,
          onItemDone: (item) => made.push(item),
          discard: (p) => deps.trash(p),
        });
      } catch (e) {
        // Whatever was finished stays, is recorded, and can be undone.
        const ops = plan.items
          .filter((item) => made.some((m) => m.destName === item.destName))
          .map((item) => ({
            from: fromRef(item.src),
            to: toRef(item.destName),
            fingerprint: made.find((m) => m.destName === item.destName)?.fingerprint ?? null,
          }));
        await deps.journal
          .append(entry(id, "copy", ops.length > 0 ? "done" : "failed", ops))
          .catch(() => {});
        deps.notify({
          text: `The copy stopped after ${plural(made.length, "item", "items")}.`,
          tone: "error",
          refresh: true,
        });
        throw e;
      }

      await deps.journal.append(
        entry(
          id,
          "copy",
          "done",
          plan.items.map((item) => ({
            from: fromRef(item.src),
            to: toRef(item.destName),
            fingerprint: made.find((m) => m.destName === item.destName)?.fingerprint ?? null,
          })),
        ),
      );
      deps.notify({
        text: `Copied ${plural(made.length, "item", "items")} into “${folderName}”`,
        tone: "done",
        refresh: true,
      });
      return { status: "copied", count: made.length };
    },

    transfer: (refs, dest, mode) => transfers.transfer(refs, dest, mode),
    trashItems: (refs) => transfers.trashItems(refs),
    controlTransfer: (id, action) => transfers.control(id, action),

    listIndexedFolders: () => indexing.list(),
    async setIndexing(folder, action) {
      // Stopping also removes what was sent to Twelve Labs for this folder. That can't be
      // taken back (the clips would have to be sent again), so the person is asked first.
      const sent = action === "off" ? (deps.content?.sentUnder(folder) ?? 0) : 0;
      if (sent > 0) {
        const approved = await deps.confirm({
          message: "Stop indexing this folder?",
          detail: [
            `${plural(sent, "clip was", "clips were")} sent to Twelve Labs for content search. Stopping removes ${sent === 1 ? "that copy" : "those copies"} from Twelve Labs, and ${sent === 1 ? "the clip" : "the clips"} can no longer be found by what is in ${sent === 1 ? "it" : "them"}.`,
            "Your own files are not touched.",
          ].join("\n\n"),
          accept: "Stop Indexing",
        });
        if (!approved) return indexing.list();
      }
      const list = await indexing.set(folder, action);
      if (action === "off") void deps.content?.forget(folder);
      return list;
    },
    resumeIndexing: () => indexing.resume(),
    indexingIdle: () => indexing.idle(),

    listScriptAttachments: () => scenes.attachments(),
    detachScript: (folder) => scenes.detach(folder),
    planSceneFolders: (script, parent, template) => scenes.planFolders(script, parent, template),
    applySceneFolders: (script, template, plan) => scenes.applyFolders(script, template, plan),
    planSceneSort: (parent, refs) => scenes.planSort(parent, refs),
    applySceneSort: (parent, moves) => scenes.applySort(parent, moves),

    async collect(refs, parent, rawName, mode) {
      const wanted = rawName.trim();
      if (!isValidNewName(wanted)) {
        throw new SourceError(
          "invalid",
          `“${wanted}” isn't a name a folder can have. Leave out \\ / : * ? " < > | and a dot at the end.`,
        );
      }
      const { volume, abs: parentAbs } = await resolve(parent);
      if (volume.readOnly) throw new SourceError("denied", "That drive is read-only");
      if (!(await fs.lstat(parentAbs).catch(() => null))?.isDirectory()) {
        throw new SourceError("invalid", "The new folder can only be made inside a folder");
      }
      // Never merged into a folder that is already there: a taken name gets "_2", "_3"…
      const taken = lower(await fs.readdir(parentAbs));
      let name = wanted;
      for (let n = 2; taken.has(name.toLowerCase()) && n < 10_000; n += 1) {
        name = `${wanted}_${n}`;
      }
      const result = await transfers.transfer(refs, parent, mode, { newFolder: name });
      const folder = refFor(parent.volumeId, joinRelPath(parent.path, name));
      const made = (await fs.lstat(path.join(parentAbs, name)).catch(() => null)) !== null;
      return { ...result, folder: made ? folder : null };
    },

    async planRename(refs, rule) {
      // Clashes are checked against the names in each item's own folder, so items
      // are planned folder by folder (a search can bring items from several).
      const unique = [...new Map(refs.map((ref) => [refKey(ref), ref])).values()];
      const groups = new Map<string, EntryRef[]>();
      for (const ref of unique) {
        const key = `${ref.volumeId}\n${parentRelPath(ref.path)}`;
        groups.set(key, [...(groups.get(key) ?? []), ref]);
      }
      const rows = new Map<string, RenamePlanRow>();
      for (const group of groups.values()) {
        const first = group[0];
        if (!first) continue;
        const { volume, parentAbs } = await place(first);
        if (volume.readOnly) throw new SourceError("denied", "This drive is read-only");
        const existingNames = await fs.readdir(parentAbs);
        const items: RenameItem[] = [];
        for (const ref of group) {
          const name = baseName(ref.path);
          const stats = await fs.lstat(path.join(parentAbs, name)).catch(() => null);
          if (!stats || stats.isSymbolicLink()) {
            rows.set(refKey(ref), {
              item: ref,
              from: name,
              to: name,
              status: "invalid",
              reason: stats ? "Links can't be renamed here" : "That item isn't there any more",
            });
            continue;
          }
          items.push({ ref, name, isFolder: stats.isDirectory(), meta: {} });
        }
        for (const row of planRenameRows(items, rule, { existingNames }).rows) {
          rows.set(refKey(row.item), row);
        }
      }
      return {
        rows: unique.flatMap((ref) => {
          const row = rows.get(refKey(ref));
          return row ? [row] : [];
        }),
      };
    },

    async applyRename(rows) {
      const todo = rows.filter((r) => r.status === "ok" || r.status === "clashResolved");
      if (todo.length === 0) throw new SourceError("invalid", "There is nothing to rename");

      // Every row is checked before the first file is touched, so a stale plan changes nothing.
      const jobs: { from: EntryRef; to: EntryRef; fromAbs: string; toAbs: string }[] = [];
      const claimed = new Set<string>();
      for (const row of todo) {
        const { volume, parentAbs, name, abs: fromAbs } = await place(row.item);
        if (volume.readOnly) throw new SourceError("denied", "This drive is read-only");
        if (name !== row.from) {
          throw new SourceError("invalid", "The plan is out of date. Make it again.");
        }
        if (!isValidNewName(row.to)) {
          throw new SourceError("invalid", `“${row.to}” isn't a name a file can have`);
        }
        const fromStats = await fs.lstat(fromAbs).catch(() => null);
        if (!fromStats) throw new SourceError("notFound", `“${name}” isn't there any more`);
        if (fromStats.isSymbolicLink()) {
          throw new SourceError("invalid", "Links can't be renamed here");
        }
        const claim = `${parentAbs}\n${row.to.toLowerCase()}`;
        if (claimed.has(claim)) {
          throw new SourceError("invalid", `Two items would both be named “${row.to}”`);
        }
        claimed.add(claim);
        const toAbs = path.join(parentAbs, row.to);
        const toStats = await fs.lstat(toAbs).catch(() => null);
        if (toStats) {
          // Only a change of case on a drive that ignores case lands on the item itself.
          const sameFile =
            row.to.toLowerCase() === name.toLowerCase() &&
            toStats.ino !== 0 &&
            toStats.ino === fromStats.ino &&
            toStats.dev === fromStats.dev;
          if (!sameFile) {
            throw new SourceError(
              "invalid",
              `“${row.to}” already exists here. Nothing was renamed.`,
            );
          }
        }
        jobs.push({
          from: row.item,
          to: refFor(row.item.volumeId, joinRelPath(parentRelPath(row.item.path), row.to)),
          fromAbs,
          toAbs,
        });
      }

      const id = randomUUID();
      // Written before anything happens.
      await deps.journal.append(
        entry(
          id,
          "rename",
          "planned",
          jobs.map((j) => ({ from: j.from, to: j.to, fingerprint: null })),
        ),
      );
      const done: JournalEntry["ops"] = [];
      try {
        for (const job of jobs) {
          await fs.rename(job.fromAbs, job.toAbs);
          const stats = await fs.lstat(job.toAbs).catch(() => null);
          done.push({
            from: job.from,
            to: job.to,
            fingerprint: stats === null ? null : fingerprintOf(stats),
          });
        }
      } catch {
        // Whatever was renamed stays, is recorded, and can be undone.
        await deps.journal
          .append(entry(id, "rename", done.length > 0 ? "done" : "failed", done))
          .catch(() => {});
        const message =
          done.length > 0
            ? `The rename stopped after ${plural(done.length, "item", "items")}; the rest keep their names.`
            : "Nothing was renamed. A file may be open in another program.";
        deps.notify({ text: message, tone: "error", refresh: true });
        throw new SourceError("internal", message);
      }

      const finished = entry(id, "rename", "done", done);
      await deps.journal.append(finished);
      deps.notify({
        text: `Renamed ${plural(done.length, "item", "items")}`,
        tone: "done",
        refresh: true,
      });
      return finished;
    },

    async undoLast() {
      const last = await deps.journal.lastUndoable();
      if (!last) {
        deps.notify({ text: "There's nothing to undo.", tone: "done", refresh: false });
        return { status: "nothing", count: 0 };
      }
      if (last.action === "rename") return undoRename(last);
      if (last.action === "trash") {
        return explainNoUndo(
          last,
          `The last change moved ${plural(last.ops.length, "item", "items")} to the ${trashName}. Vault can't put them back itself: open the ${trashName} and restore them. Undo again to go back one more change.`,
        );
      }
      if (last.action === "move") {
        // On one drive a move is a rename, and goes back the same way.
        if (last.ops.every((op) => op.from && op.to && op.from.volumeId === op.to.volumeId)) {
          return undoRename(last);
        }
        return explainNoUndo(
          last,
          `The last change moved items to another drive. The originals are in the ${trashName}: restore them there, and move the copies to the ${trashName} if you no longer want them. Undo again to go back one more change.`,
        );
      }

      // What can still be moved to the trash, and what has changed since.
      const targets: { abs: string; name: string }[] = [];
      let changed = 0;
      // A folder Vault made (Collect, scene folders) is only taken away while it is empty: whatever a
      // person has put in it since is theirs.
      const madeFolder =
        last.action === "create" && last.ops.some((op) => op.fingerprint === "dir");
      for (const op of last.ops) {
        if (!op.to) continue;
        try {
          const { abs } = await resolve(op.to);
          const stats = await fs.lstat(abs).catch(() => null);
          if (!stats) continue; // already gone
          const same =
            op.fingerprint === null ||
            (op.fingerprint === "dir" &&
              stats.isDirectory() &&
              (!madeFolder || (await fs.readdir(abs)).length === 0)) ||
            op.fingerprint === `${stats.size}:${Math.round(stats.mtimeMs)}`;
          if (same) targets.push({ abs, name: path.basename(abs) });
          else changed += 1;
        } catch {
          changed += 1; // drive not connected, or the path no longer resolves
        }
      }

      const severalFolders = madeFolder && last.ops.length > 1;
      const what = severalFolders
        ? "new folders"
        : madeFolder
          ? "new folder"
          : last.action === "create"
            ? "zip"
            : "copy";
      const approved = await deps.confirm({
        message: `Undo the last ${what}?`,
        detail: [
          targets.length > 0
            ? `These will be moved to the ${trashName}:\n${targets
                .slice(0, 8)
                .map((t) => `• ${t.name}`)
                .join("\n")}${targets.length > 8 ? `\n…and ${targets.length - 8} more` : ""}`
            : "There is nothing left to move.",
          changed > 0
            ? madeFolder
              ? severalFolders
                ? `${plural(changed, "folder has", "folders have")} things in ${changed === 1 ? "it" : "them"} now or can't be reached, so ${changed === 1 ? "it is" : "they are"} left alone.`
                : "The folder has things in it now or can't be reached, so it is left alone."
              : `${plural(changed, "item", "items")} changed since or can't be reached, so ${changed === 1 ? "it is" : "they are"} left alone.`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        accept: `Move to ${trashName}`,
      });
      if (!approved) return { status: "cancelled", count: 0 };

      // Recorded before the first item is moved.
      await deps.journal.append({
        ...last,
        at: new Date().toISOString(),
        undoneAt: new Date().toISOString(),
      });
      let moved = 0;
      for (const target of targets) {
        try {
          await deps.trash(target.abs);
          moved += 1;
        } catch {
          changed += 1;
        }
      }
      deps.notify({
        text:
          `Moved ${plural(moved, "item", "items")} to the ${trashName}` +
          (changed > 0 ? `; ${changed} left alone` : ""),
        tone: changed > 0 ? "error" : "done",
        refresh: true,
      });
      return { status: "undone", count: moved };
    },
  };
}
