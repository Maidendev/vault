import {
  IPC_CHANNELS,
  SourceError,
  compressRequestSchema,
  compressResponseSchema,
  copyInRequestSchema,
  copyInResponseSchema,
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
import type { FavoritesFileStore } from "./favorites";
import { listDirectory, resolveRealInVolume } from "./fs/list";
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
  /** The small picture shown under the pointer while files are dragged out. */
  dragIcon: (absPath: string) => Promise<NativeImage>;
  /** Is this URL the app's own page? */
  isAppUrl: (url: string) => boolean;
}

export function registerIpc({ volumes, favorites, menu, ops, dragIcon, isAppUrl }: IpcDeps): void {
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
