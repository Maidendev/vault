import {
  IPC_CHANNELS,
  ipcResultSchema,
  listRequestSchema,
  listResponseSchema,
  listVolumesResponseSchema,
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

  onVolumesChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(IPC_CHANNELS.volumesChanged, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.volumesChanged, listener);
    };
  },
};

contextBridge.exposeInMainWorld("vault", bridge);
