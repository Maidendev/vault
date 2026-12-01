import {
  IPC_CHANNELS,
  SourceError,
  getFavoritesResponseSchema,
  listRequestSchema,
  listResponseSchema,
  listVolumesResponseSchema,
  setFavoritesRequestSchema,
  setFavoritesResponseSchema,
  type IpcResult,
  type SourceErrorCode,
} from "@maiden-vault/core";
import { ipcMain, type IpcMainInvokeEvent } from "electron";
import type { z } from "zod";
import type { FavoritesFileStore } from "./favorites";
import { listDirectory, resolveInVolume } from "./fs/list";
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
  /** Is this URL the app's own page? */
  isAppUrl: (url: string) => boolean;
}

export function registerIpc({ volumes, favorites, isAppUrl }: IpcDeps): void {
  /** Only the app's own top-level page may call in. */
  const trusted = (event: IpcMainInvokeEvent): boolean => {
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
    return listDirectory(resolveInVolume(volume.mountPath, dir.path), dir, opts);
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
