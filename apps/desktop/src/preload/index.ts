import {
  IPC_CHANNELS,
  entryActionRequestSchema,
  entryActionResponseSchema,
  getFavoritesResponseSchema,
  ipcResultSchema,
  listRequestSchema,
  listResponseSchema,
  listVolumesResponseSchema,
  menuCommandSchema,
  menuStateSchema,
  setFavoritesRequestSchema,
  setFavoritesResponseSchema,
  type IpcResult,
} from "@maiden-vault/core";
import { contextBridge, ipcRenderer } from "electron";
import type { z } from "zod";
import type { VaultBridge } from "../shared/bridge";

// The preload script: runs sandboxed, with context isolation, and exposes one
// small typed object. The page never gets ipcRenderer itself, only these
// functions, and both what goes out and what comes back is parsed.

const volumesResult = ipcResultSchema(listVolumesResponseSchema);
const listResult = ipcResultSchema(listResponseSchema);
const getFavoritesResult = ipcResultSchema(getFavoritesResponseSchema);
const setFavoritesResult = ipcResultSchema(setFavoritesResponseSchema);
const entryActionResult = ipcResultSchema(entryActionResponseSchema);

const refused: IpcResult<never> = {
  ok: false,
  error: { code: "invalid", message: "The request wasn't understood" },
};

function parsed<S extends z.ZodTypeAny>(schema: S, raw: unknown): z.infer<S> | IpcResult<never> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data as z.infer<S>;
  return {
    ok: false,
    error: { code: "internal", message: "Maiden Vault got a reply it couldn't read" },
  };
}

const bridge: VaultBridge = {
  platform: process.platform,

  listVolumes: async () =>
    parsed(volumesResult, await ipcRenderer.invoke(IPC_CHANNELS.listVolumes)),

  list: async (request) => {
    const checked = listRequestSchema.safeParse(request);
    if (!checked.success) {
      return { ok: false, error: { code: "invalid", message: "The request wasn't understood" } };
    }
    return parsed(listResult, await ipcRenderer.invoke(IPC_CHANNELS.list, checked.data));
  },

  getFavorites: async () =>
    parsed(getFavoritesResult, await ipcRenderer.invoke(IPC_CHANNELS.getFavorites)),

  setFavorites: async (favorites) => {
    const checked = setFavoritesRequestSchema.safeParse(favorites);
    if (!checked.success) {
      return { ok: false, error: { code: "invalid", message: "The request wasn't understood" } };
    }
    return parsed(
      setFavoritesResult,
      await ipcRenderer.invoke(IPC_CHANNELS.setFavorites, checked.data),
    );
  },

  onVolumesChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(IPC_CHANNELS.volumesChanged, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.volumesChanged, listener);
    };
  },

  reveal: async (ref) => {
    const checked = entryActionRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(entryActionResult, await ipcRenderer.invoke(IPC_CHANNELS.reveal, checked.data));
  },

  copyPath: async (ref) => {
    const checked = entryActionRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(entryActionResult, await ipcRenderer.invoke(IPC_CHANNELS.copyPath, checked.data));
  },

  onMenuCommand: (cb) => {
    const listener = (_event: unknown, raw: unknown) => {
      const command = menuCommandSchema.safeParse(raw);
      if (command.success) cb(command.data);
    };
    ipcRenderer.on(IPC_CHANNELS.menuCommand, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.menuCommand, listener);
    };
  },

  setMenuState: (state) => {
    const checked = menuStateSchema.safeParse(state);
    if (checked.success) ipcRenderer.send(IPC_CHANNELS.menuState, checked.data);
  },
};

contextBridge.exposeInMainWorld("vault", bridge);
