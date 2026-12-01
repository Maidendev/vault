import type { IpcResult, ListPage, ListRequest, Volume } from "@maiden-vault/core";

/**
 * What the preload script puts on `window.vault`: the only door between the
 * sandboxed renderer and the main process. One method per Source call; every
 * payload is parsed with the core schemas on both sides.
 */
export interface VaultBridge {
  /** "win32", "darwin", "linux". */
  readonly platform: string;
  listVolumes(): Promise<IpcResult<Volume[]>>;
  list(request: ListRequest): Promise<IpcResult<ListPage>>;
  /** Fires when a drive is mounted, ejected or changes. Returns the unsubscribe. */
  onVolumesChanged(cb: () => void): () => void;
}
