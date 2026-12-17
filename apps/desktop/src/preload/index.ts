import {
  IPC_CHANNELS,
  applyRenameRequestSchema,
  applyRenameResponseSchema,
  planRenameRequestSchema,
  planRenameResponseSchema,
  searchRequestSchema,
  searchResponseSchema,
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
  planSceneFoldersRequestSchema,
  planSceneFoldersResponseSchema,
  planSceneSortRequestSchema,
  planSceneSortResponseSchema,
  scriptAttachmentsResponseSchema,
  chooseFolderResponseSchema,
  collectRequestSchema,
  collectResponseSchema,
  compressRequestSchema,
  compressResponseSchema,
  copyInRequestSchema,
  copyInResponseSchema,
  transferControlSchema,
  transferProgressSchema,
  transferRequestSchema,
  transferResponseSchema,
  trashItemsRequestSchema,
  trashItemsResponseSchema,
  noticeSchema,
  openWithListResponseSchema,
  openWithRequestSchema,
  startDragRequestSchema,
  entryActionRequestSchema,
  entryActionResponseSchema,
  getFavoritesResponseSchema,
  ipcResultSchema,
  listRequestSchema,
  listResponseSchema,
  listVolumesResponseSchema,
  menuCommandSchema,
  menuStateSchema,
  playableRequestSchema,
  playableResponseSchema,
  probeRequestSchema,
  probeResponseSchema,
  sequenceRequestSchema,
  sequenceResponseSchema,
  setFavoritesRequestSchema,
  setFavoritesResponseSchema,
  type IpcResult,
} from "@maiden-vault/core";
import { contextBridge, ipcRenderer, webUtils } from "electron";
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
const openWithListResult = ipcResultSchema(openWithListResponseSchema);
const compressResult = ipcResultSchema(compressResponseSchema);
const copyInResult = ipcResultSchema(copyInResponseSchema);
const transferResult = ipcResultSchema(transferResponseSchema);
const trashItemsResult = ipcResultSchema(trashItemsResponseSchema);
const collectResult = ipcResultSchema(collectResponseSchema);
const chooseFolderResult = ipcResultSchema(chooseFolderResponseSchema);
const playableResult = ipcResultSchema(playableResponseSchema);
const sequenceResult = ipcResultSchema(sequenceResponseSchema);
const probeResult = ipcResultSchema(probeResponseSchema);
const searchResult = ipcResultSchema(searchResponseSchema);
const planRenameResult = ipcResultSchema(planRenameResponseSchema);
const applyRenameResult = ipcResultSchema(applyRenameResponseSchema);
const scriptAttachmentsResult = ipcResultSchema(scriptAttachmentsResponseSchema);
const indexedFoldersResult = ipcResultSchema(indexedFoldersResponseSchema);
const contentStatusResult = ipcResultSchema(contentStatusResponseSchema);
const contentEstimateResult = ipcResultSchema(contentEstimateResponseSchema);
const contentSendResult = ipcResultSchema(contentSendResponseSchema);
const planSceneFoldersResult = ipcResultSchema(planSceneFoldersResponseSchema);
const applySceneFoldersResult = ipcResultSchema(applySceneFoldersResponseSchema);
const planSceneSortResult = ipcResultSchema(planSceneSortResponseSchema);
const applySceneSortResult = ipcResultSchema(applySceneSortResponseSchema);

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

  playable: async (request) => {
    const checked = playableRequestSchema.safeParse(request);
    if (!checked.success) return refused;
    return parsed(playableResult, await ipcRenderer.invoke(IPC_CHANNELS.playable, checked.data));
  },

  probe: async (ref) => {
    const checked = probeRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(probeResult, await ipcRenderer.invoke(IPC_CHANNELS.probe, checked.data));
  },

  sequence: async (ref) => {
    const checked = sequenceRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(sequenceResult, await ipcRenderer.invoke(IPC_CHANNELS.sequence, checked.data));
  },

  search: async (query) => {
    const checked = searchRequestSchema.safeParse(query);
    if (!checked.success) return refused;
    return parsed(searchResult, await ipcRenderer.invoke(IPC_CHANNELS.search, checked.data));
  },

  planRename: async (refs, rule) => {
    const checked = planRenameRequestSchema.safeParse({ refs, rule });
    if (!checked.success) return refused;
    return parsed(
      planRenameResult,
      await ipcRenderer.invoke(IPC_CHANNELS.planRename, checked.data),
    );
  },

  applyRename: async (rows) => {
    const checked = applyRenameRequestSchema.safeParse({ rows });
    if (!checked.success) return refused;
    return parsed(
      applyRenameResult,
      await ipcRenderer.invoke(IPC_CHANNELS.applyRename, checked.data),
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

  open: async (ref) => {
    const checked = entryActionRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(entryActionResult, await ipcRenderer.invoke(IPC_CHANNELS.open, checked.data));
  },

  openWithList: async (ref) => {
    const checked = entryActionRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(
      openWithListResult,
      await ipcRenderer.invoke(IPC_CHANNELS.openWithList, checked.data),
    );
  },

  openWith: async (ref, appId) => {
    const checked = openWithRequestSchema.safeParse({ ref, appId });
    if (!checked.success) return refused;
    return parsed(entryActionResult, await ipcRenderer.invoke(IPC_CHANNELS.openWith, checked.data));
  },

  chooseApp: async (ref) => {
    const checked = entryActionRequestSchema.safeParse(ref);
    if (!checked.success) return refused;
    return parsed(
      entryActionResult,
      await ipcRenderer.invoke(IPC_CHANNELS.chooseApp, checked.data),
    );
  },

  compress: async (refs) => {
    const checked = compressRequestSchema.safeParse({ refs });
    if (!checked.success) return refused;
    return parsed(compressResult, await ipcRenderer.invoke(IPC_CHANNELS.compress, checked.data));
  },

  copyIn: async (dest, paths) => {
    const checked = copyInRequestSchema.safeParse({ dest, paths });
    if (!checked.success) return refused;
    return parsed(copyInResult, await ipcRenderer.invoke(IPC_CHANNELS.copyIn, checked.data));
  },

  transfer: async (refs, dest, mode) => {
    const checked = transferRequestSchema.safeParse({ refs, dest, mode });
    if (!checked.success) return refused;
    return parsed(transferResult, await ipcRenderer.invoke(IPC_CHANNELS.transfer, checked.data));
  },

  trashItems: async (refs) => {
    const checked = trashItemsRequestSchema.safeParse({ refs });
    if (!checked.success) return refused;
    return parsed(
      trashItemsResult,
      await ipcRenderer.invoke(IPC_CHANNELS.trashItems, checked.data),
    );
  },

  collect: async (refs, parent, name, mode) => {
    const checked = collectRequestSchema.safeParse({ refs, parent, name, mode });
    if (!checked.success) return refused;
    return parsed(collectResult, await ipcRenderer.invoke(IPC_CHANNELS.collect, checked.data));
  },

  chooseFolder: async () =>
    parsed(chooseFolderResult, await ipcRenderer.invoke(IPC_CHANNELS.chooseFolder)),

  indexedFolders: async () =>
    parsed(indexedFoldersResult, await ipcRenderer.invoke(IPC_CHANNELS.indexedFolders)),

  setIndexing: async (folder, action) => {
    const checked = setIndexingRequestSchema.safeParse({ folder, action });
    if (!checked.success) return refused;
    return parsed(
      indexedFoldersResult,
      await ipcRenderer.invoke(IPC_CHANNELS.setIndexing, checked.data),
    );
  },

  contentStatus: async () =>
    parsed(contentStatusResult, await ipcRenderer.invoke(IPC_CHANNELS.contentStatus)),

  contentEstimate: async (folder) => {
    const checked = contentFolderRequestSchema.safeParse({ folder });
    if (!checked.success) return refused;
    return parsed(
      contentEstimateResult,
      await ipcRenderer.invoke(IPC_CHANNELS.contentEstimate, checked.data),
    );
  },

  contentSend: async (folder) => {
    const checked = contentFolderRequestSchema.safeParse({ folder });
    if (!checked.success) return refused;
    return parsed(
      contentSendResult,
      await ipcRenderer.invoke(IPC_CHANNELS.contentSend, checked.data),
    );
  },

  contentControl: async (action) => {
    const checked = contentControlRequestSchema.safeParse({ action });
    if (!checked.success) return refused;
    return parsed(
      contentStatusResult,
      await ipcRenderer.invoke(IPC_CHANNELS.contentControl, checked.data),
    );
  },

  scriptAttachments: async () =>
    parsed(scriptAttachmentsResult, await ipcRenderer.invoke(IPC_CHANNELS.scriptAttachments)),

  detachScript: async (folder) => {
    const checked = detachScriptRequestSchema.safeParse(folder);
    if (!checked.success) return refused;
    return parsed(
      entryActionResult,
      await ipcRenderer.invoke(IPC_CHANNELS.detachScript, checked.data),
    );
  },

  planSceneFolders: async (script, parent, template) => {
    const checked = planSceneFoldersRequestSchema.safeParse({ script, parent, template });
    if (!checked.success) return refused;
    return parsed(
      planSceneFoldersResult,
      await ipcRenderer.invoke(IPC_CHANNELS.planSceneFolders, checked.data),
    );
  },

  applySceneFolders: async (script, template, plan) => {
    const checked = applySceneFoldersRequestSchema.safeParse({ script, template, plan });
    if (!checked.success) return refused;
    return parsed(
      applySceneFoldersResult,
      await ipcRenderer.invoke(IPC_CHANNELS.applySceneFolders, checked.data),
    );
  },

  planSceneSort: async (parent, refs) => {
    const checked = planSceneSortRequestSchema.safeParse({ parent, refs });
    if (!checked.success) return refused;
    return parsed(
      planSceneSortResult,
      await ipcRenderer.invoke(IPC_CHANNELS.planSceneSort, checked.data),
    );
  },

  applySceneSort: async (parent, moves) => {
    const checked = applySceneSortRequestSchema.safeParse({ parent, moves });
    if (!checked.success) return refused;
    return parsed(
      applySceneSortResult,
      await ipcRenderer.invoke(IPC_CHANNELS.applySceneSort, checked.data),
    );
  },

  controlTransfer: (control) => {
    const checked = transferControlSchema.safeParse(control);
    if (checked.success) ipcRenderer.send(IPC_CHANNELS.transferControl, checked.data);
  },

  onTransferProgress: (cb) => {
    const listener = (_event: unknown, raw: unknown) => {
      const progress = transferProgressSchema.safeParse(raw);
      if (progress.success) cb(progress.data);
    };
    ipcRenderer.on(IPC_CHANNELS.transferProgress, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.transferProgress, listener);
    };
  },

  startDrag: (refs) => {
    const checked = startDragRequestSchema.safeParse({ refs });
    if (checked.success) ipcRenderer.send(IPC_CHANNELS.startDrag, checked.data);
  },

  onNotice: (cb) => {
    const listener = (_event: unknown, raw: unknown) => {
      const notice = noticeSchema.safeParse(raw);
      if (notice.success) cb(notice.data);
    };
    ipcRenderer.on(IPC_CHANNELS.notice, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.notice, listener);
    };
  },

  // Only files on disk have a path; anything else dropped on the page gives "".
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
};

contextBridge.exposeInMainWorld("vault", bridge);
