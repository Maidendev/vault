import {
  IPC_CHANNELS,
  MAX_LIST_LIMIT,
  SourceError,
  applyRenameRequestSchema,
  applyRenameResponseSchema,
  planRenameRequestSchema,
  planRenameResponseSchema,
  searchRequestSchema,
  searchResponseSchema,
  baseName,
  buildMediaUrl,
  isFrameName,
  kindForName,
  chooseFolderResponseSchema,
  collectRequestSchema,
  collectResponseSchema,
  compressRequestSchema,
  compressResponseSchema,
  applySceneFoldersRequestSchema,
  applySceneFoldersResponseSchema,
  applySceneSortRequestSchema,
  applySceneSortResponseSchema,
  detachScriptRequestSchema,
  contentControlRequestSchema,
  contentEstimateResponseSchema,
  contentFolderRequestSchema,
  contentSendResponseSchema,
  contentStatusResponseSchema,
  indexedFoldersResponseSchema,
  setIndexingRequestSchema,
  setIndexingResponseSchema,
  planSceneFoldersRequestSchema,
  planSceneFoldersResponseSchema,
  planSceneSortRequestSchema,
  planSceneSortResponseSchema,
  scriptAttachmentsResponseSchema,
  copyInRequestSchema,
  copyInResponseSchema,
  transferControlSchema,
  transferRequestSchema,
  transferResponseSchema,
  trashItemsRequestSchema,
  trashItemsResponseSchema,
  openWithListResponseSchema,
  openWithRequestSchema,
  startDragRequestSchema,
  entryActionRequestSchema,
  entryActionResponseSchema,
  getFavoritesResponseSchema,
  listRequestSchema,
  listResponseSchema,
  listVolumesResponseSchema,
  menuStateSchema,
  playableRequestSchema,
  playableResponseSchema,
  probeRequestSchema,
  probeResponseSchema,
  sequenceRequestSchema,
  sequenceResponseSchema,
  setFavoritesRequestSchema,
  setFavoritesResponseSchema,
  type EntryRef,
  type IpcResult,
  type SourceErrorCode,
} from "@maiden-vault/core";
import {
  clipboard,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type NativeImage,
} from "electron";
import fs from "node:fs/promises";
import type { z } from "zod";
import type { ContentService } from "./content/service";
import type { FavoritesFileStore } from "./favorites";
import { listDirectory, resolveRealInVolume } from "./fs/list";
import { locateAbsolutePath } from "./fs/locate";
import { DEFAULT_SEARCH_OPTIONS, searchDirectory } from "./fs/search";
import { readMediaInfo } from "./media/details";
import type { PlaybackService } from "./media/playback";
import { findSequence, sequenceInfoOf } from "./media/sequence";
import type { MenuController } from "./menu";
import type { FileOps } from "./ops";
import type { VolumeService } from "./volumes";

// One handler per Source method. Every handler checks who is asking, parses
// what it was sent, and parses what it sends back. Errors go back as data;
// details stay in the main process log.

const LOCAL_SOURCE_ID = "local";

function fail(code: SourceErrorCode, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

interface IpcDeps {
  volumes: VolumeService;
  favorites: FavoritesFileStore;
  menu: MenuController;
  ops: FileOps;
  content: ContentService;
  playback: PlaybackService;
  /** The small picture shown under the pointer while files are dragged out. */
  dragIcon: (absPath: string) => Promise<NativeImage>;
  /** Is this URL the app's own page? */
  isAppUrl: (url: string) => boolean;
  /** The system's folder picker; the chosen folder's full path, or null if the person cancelled. */
  chooseFolder: () => Promise<string | null>;
}

export function registerIpc({
  volumes,
  favorites,
  menu,
  ops,
  content,
  playback,
  dragIcon,
  isAppUrl,
  chooseFolder,
}: IpcDeps): void {
  /** Only the app's own top-level page may call in. */
  const trusted = (event: IpcMainInvokeEvent | IpcMainEvent): boolean => {
    const frame = event.senderFrame;
    return frame !== null && frame === event.sender.mainFrame && isAppUrl(frame.url);
  };

  function handle<Req, Res>(
    channel: string,
    requestSchema: z.ZodType<Req, z.ZodTypeDef, unknown> | null,
    responseSchema: z.ZodType<Res, z.ZodTypeDef, unknown>,
    fn: (request: Req) => Promise<unknown>,
  ): void {
    ipcMain.handle(channel, async (event, raw: unknown): Promise<IpcResult<Res>> => {
      if (!trusted(event))
        return fail("denied", "This page may not use Maiden Vault's file bridge");
      let request = undefined as Req;
      if (requestSchema) {
        const parsed = requestSchema.safeParse(raw);
        if (!parsed.success) return fail("invalid", "The request wasn't understood");
        request = parsed.data;
      }
      try {
        return { ok: true, value: responseSchema.parse(await fn(request)) };
      } catch (e) {
        if (e instanceof SourceError) return fail(e.code, e.message);
        console.error(`[ipc] ${channel} failed:`, e);
        return fail("internal", "Something went wrong reading this location");
      }
    });
  }

  handle(IPC_CHANNELS.listVolumes, null, listVolumesResponseSchema, () => volumes.list());

  handle(IPC_CHANNELS.list, listRequestSchema, listResponseSchema, async ({ dir, opts }) => {
    if (dir.sourceId !== LOCAL_SOURCE_ID) throw new SourceError("invalid", "Not a local folder");
    await volumes.list();
    const volume = volumes.find(dir.volumeId);
    if (!volume) throw new SourceError("offline", "This drive is no longer connected");
    return listDirectory(await resolveRealInVolume(volume.mountPath, dir.path), dir, opts);
  });

  /** The absolute path for a reference on a connected local drive. */
  async function absolutePathOf(ref: EntryRef): Promise<string> {
    if (ref.sourceId !== LOCAL_SOURCE_ID) throw new SourceError("invalid", "Not a local item");
    await volumes.list();
    const volume = volumes.find(ref.volumeId);
    if (!volume) throw new SourceError("offline", "This drive is no longer connected");
    return resolveRealInVolume(volume.mountPath, ref.path);
  }

  /** A plain file on a connected drive (not a link, not a folder): its real path and a fingerprint of its state. */
  async function plainFile(ref: EntryRef): Promise<{ absPath: string; fingerprint: string }> {
    const absPath = await absolutePathOf(ref);
    const stats = await fs.lstat(absPath).catch(() => {
      throw new SourceError("notFound", "That file isn't there any more");
    });
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw new SourceError("invalid", "That isn't a file");
    }
    return { absPath, fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}` };
  }

  // Playing. Video and audio play as they are when the window can decode them, or
  // through a proxy the app makes; an image that is one frame of a numbered run can
  // play the whole run. The page asks again to follow a proxy to the end.
  handle(
    IPC_CHANNELS.playable,
    playableRequestSchema,
    playableResponseSchema,
    async ({ ref, opts }) => {
      const name = baseName(ref.path);
      const kind = kindForName(name, false);
      if (opts.mode === "sequence" ? !isFrameName(name) : kind !== "video" && kind !== "audio") {
        throw new SourceError("invalid", "This kind of item can't be played");
      }
      const { absPath, fingerprint } = await plainFile(ref);
      const result = await playback.plan({
        absPath,
        fingerprint,
        mode: opts.mode,
        frameRate: opts.frameRate,
        sequence: opts.mode === "sequence" ? await findSequence(absPath) : null,
      });
      if (result.kind === "native") {
        return {
          kind: "native" as const,
          url: buildMediaUrl({ kind: "file", volumeId: ref.volumeId, path: ref.path }),
        };
      }
      return result;
    },
  );

  // What is inside a media file, for the Details panel. Only video, audio and images are
  // opened; ffmpeg reads the file and its output is parsed, never trusted (media/details.ts).
  handle(IPC_CHANNELS.probe, probeRequestSchema, probeResponseSchema, async (ref) => {
    const name = baseName(ref.path);
    const kind = kindForName(name, false);
    if (kind !== "video" && kind !== "audio" && kind !== "image") {
      throw new SourceError("invalid", "This kind of item has no media details");
    }
    const { absPath, fingerprint } = await plainFile(ref);
    const info = await readMediaInfo(absPath, { isImage: kind === "image", fingerprint });
    if (!info) throw new SourceError("invalid", "This file's details couldn't be read");
    return info;
  });

  // Search by name inside the open folder and everything under it. A newer search
  // ends the walk of an older one, so typing quickly never leaves several running.
  let latestSearch = 0;
  handle(IPC_CHANNELS.search, searchRequestSchema, searchResponseSchema, async (query) => {
    if (query.scope === null) throw new SourceError("invalid", "Open a folder to search in it");
    const absRoot = await absolutePathOf(query.scope);
    const mine = (latestSearch += 1);
    return searchDirectory(absRoot, query.scope, query.text, {
      ...DEFAULT_SEARCH_OPTIONS,
      limit: Math.min(query.limit, MAX_LIST_LIMIT),
      isCancelled: () => latestSearch !== mine,
    });
  });

  // Batch rename: a plan first (nothing changes), then the same plan applied.
  handle(
    IPC_CHANNELS.planRename,
    planRenameRequestSchema,
    planRenameResponseSchema,
    ({ refs, rule }) => ops.planRename(refs, rule),
  );
  handle(
    IPC_CHANNELS.applyRename,
    applyRenameRequestSchema,
    applyRenameResponseSchema,
    ({ rows }) => ops.applyRename(rows),
  );

  handle(IPC_CHANNELS.sequence, sequenceRequestSchema, sequenceResponseSchema, async (ref) => {
    if (!isFrameName(baseName(ref.path))) return null;
    const { absPath } = await plainFile(ref);
    const found = await findSequence(absPath);
    return found ? sequenceInfoOf(found) : null;
  });

  // Show in Explorer / Finder. A drive's top folder is opened; anything else is shown selected.
  handle(IPC_CHANNELS.reveal, entryActionRequestSchema, entryActionResponseSchema, async (ref) => {
    const absPath = await absolutePathOf(ref);
    if (ref.path === "") {
      if ((await shell.openPath(absPath)) !== "") {
        throw new SourceError("notFound", "That drive couldn't be opened");
      }
      return true;
    }
    await fs.lstat(absPath).catch(() => {
      throw new SourceError("notFound", "That item isn't there any more");
    });
    shell.showItemInFolder(absPath);
    return true;
  });

  handle(
    IPC_CHANNELS.copyPath,
    entryActionRequestSchema,
    entryActionResponseSchema,
    async (ref) => {
      clipboard.writeText(await absolutePathOf(ref));
      return true;
    },
  );

  // Open, Open with, zip and drop-in. The rules live in ops/ (see ops/index.ts).
  const done = async (work: Promise<unknown>) => {
    await work;
    return true as const;
  };
  handle(IPC_CHANNELS.open, entryActionRequestSchema, entryActionResponseSchema, (ref) =>
    done(ops.open(ref)),
  );
  handle(IPC_CHANNELS.openWithList, entryActionRequestSchema, openWithListResponseSchema, (ref) =>
    ops.openWithList(ref),
  );
  handle(
    IPC_CHANNELS.openWith,
    openWithRequestSchema,
    entryActionResponseSchema,
    ({ ref, appId }) => done(ops.openWith(ref, appId)),
  );
  handle(IPC_CHANNELS.chooseApp, entryActionRequestSchema, entryActionResponseSchema, (ref) =>
    done(ops.chooseApp(ref)),
  );
  handle(
    IPC_CHANNELS.compress,
    compressRequestSchema,
    compressResponseSchema,
    async ({ refs }) => ({
      ref: await ops.compress(refs),
    }),
  );
  handle(IPC_CHANNELS.copyIn, copyInRequestSchema, copyInResponseSchema, ({ dest, paths }) =>
    ops.copyIn(dest, paths),
  );

  // Copy, move (cut and paste) and delete. Each asks the person in a dialog before anything
  // changes; progress comes back on its own channel while it runs.
  handle(
    IPC_CHANNELS.transfer,
    transferRequestSchema,
    transferResponseSchema,
    ({ refs, dest, mode }) => ops.transfer(refs, dest, mode),
  );
  handle(IPC_CHANNELS.trashItems, trashItemsRequestSchema, trashItemsResponseSchema, ({ refs }) =>
    ops.trashItems(refs),
  );
  // Collect: items into a new folder, in a place the person chose. The folder picker is the
  // system's own; what comes back to the page is a reference on a connected drive, never
  // a bare path, and a folder outside every drive Vault can see is refused.
  handle(
    IPC_CHANNELS.collect,
    collectRequestSchema,
    collectResponseSchema,
    ({ refs, parent, name, mode }) => ops.collect(refs, parent, name, mode),
  );
  handle(IPC_CHANNELS.chooseFolder, null, chooseFolderResponseSchema, async () => {
    const picked = await chooseFolder();
    if (picked === null) return null;
    const place = locateAbsolutePath(await volumes.list(), picked);
    if (!place) {
      throw new SourceError("invalid", "That folder isn't on a drive Maiden Vault can see");
    }
    return {
      ref: { sourceId: LOCAL_SOURCE_ID, volumeId: place.volumeId, path: place.path },
      label: picked,
    };
  });
  // Indexing: which folders Vault keeps track of. Switching it on or off touches no files.
  handle(IPC_CHANNELS.indexedFolders, null, indexedFoldersResponseSchema, () =>
    ops.listIndexedFolders(),
  );
  handle(
    IPC_CHANNELS.setIndexing,
    setIndexingRequestSchema,
    setIndexingResponseSchema,
    ({ folder, action }) => ops.setIndexing(folder, action),
  );
  // Content search (Twelve Labs). The key never crosses this bridge: the page is told
  // counts and states, and asks for an estimate or a send by folder.
  handle(IPC_CHANNELS.contentStatus, null, contentStatusResponseSchema, async () =>
    content.status(),
  );
  handle(
    IPC_CHANNELS.contentEstimate,
    contentFolderRequestSchema,
    contentEstimateResponseSchema,
    ({ folder }) => content.estimate(folder),
  );
  handle(
    IPC_CHANNELS.contentSend,
    contentFolderRequestSchema,
    contentSendResponseSchema,
    ({ folder }) => content.send(folder),
  );
  handle(
    IPC_CHANNELS.contentControl,
    contentControlRequestSchema,
    contentStatusResponseSchema,
    async ({ action }) => content.control(action),
  );
  // Scripts and scene folders. The plans are read in the page; carrying one out works it
  // out again here and refuses a plan that no longer matches the disk.
  handle(IPC_CHANNELS.scriptAttachments, null, scriptAttachmentsResponseSchema, () =>
    ops.listScriptAttachments(),
  );
  handle(
    IPC_CHANNELS.detachScript,
    detachScriptRequestSchema,
    entryActionResponseSchema,
    async (folder) => {
      await ops.detachScript(folder);
      return true as const;
    },
  );
  handle(
    IPC_CHANNELS.planSceneFolders,
    planSceneFoldersRequestSchema,
    planSceneFoldersResponseSchema,
    ({ script, parent, template }) => ops.planSceneFolders(script, parent, template),
  );
  handle(
    IPC_CHANNELS.applySceneFolders,
    applySceneFoldersRequestSchema,
    applySceneFoldersResponseSchema,
    ({ script, template, plan }) => ops.applySceneFolders(script, template, plan),
  );
  handle(
    IPC_CHANNELS.planSceneSort,
    planSceneSortRequestSchema,
    planSceneSortResponseSchema,
    ({ parent, refs }) => ops.planSceneSort(parent, refs),
  );
  handle(
    IPC_CHANNELS.applySceneSort,
    applySceneSortRequestSchema,
    applySceneSortResponseSchema,
    ({ parent, moves }) => ops.applySceneSort(parent, moves),
  );
  ipcMain.on(IPC_CHANNELS.transferControl, (event, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = transferControlSchema.safeParse(raw);
    if (parsed.success) ops.controlTransfer(parsed.data.id, parsed.data.action);
  });

  // Dragging files out to other apps (Explorer, Finder, Maiden, Premiere…): a real
  // operating-system drag of the real files. No reply; a bad request is ignored.
  ipcMain.on(IPC_CHANNELS.startDrag, (event, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = startDragRequestSchema.safeParse(raw);
    if (!parsed.success) return;
    void (async () => {
      try {
        const files = await Promise.all(parsed.data.refs.map(absolutePathOf));
        const first = files[0];
        if (first === undefined) return;
        event.sender.startDrag({ file: first, files, icon: await dragIcon(first) });
      } catch (e) {
        console.error("[drag] couldn't start:", e instanceof Error ? e.message : e);
      }
    })();
  });

  // The page tells the menu what's on screen. No reply; a bad message is ignored.
  ipcMain.on(IPC_CHANNELS.menuState, (event, raw: unknown) => {
    if (!trusted(event)) return;
    const parsed = menuStateSchema.safeParse(raw);
    if (parsed.success) menu.setState(parsed.data);
  });

  handle(IPC_CHANNELS.getFavorites, null, getFavoritesResponseSchema, () => favorites.load());

  handle(
    IPC_CHANNELS.setFavorites,
    setFavoritesRequestSchema,
    setFavoritesResponseSchema,
    async (list) => {
      await favorites.save(list);
      return true;
    },
  );
}
