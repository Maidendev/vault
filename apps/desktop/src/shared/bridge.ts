import type {
  EntryRef,
  Favorite,
  IpcResult,
  ListPage,
  ListRequest,
  MenuCommand,
  MenuState,
  Volume,
} from "@maiden-vault/core";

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
  /** Pinned folders, kept in the app's data folder. */
  getFavorites(): Promise<IpcResult<Favorite[]>>;
  setFavorites(favorites: Favorite[]): Promise<IpcResult<true>>;
  /** Fires when a drive is mounted, ejected or changes. Returns the unsubscribe. */
  onVolumesChanged(cb: () => void): () => void;
  /** Show a file or folder in Explorer / Finder. */
  reveal(ref: EntryRef): Promise<IpcResult<true>>;
  /** Put the item's full path on the clipboard. */
  copyPath(ref: EntryRef): Promise<IpcResult<true>>;
  /** The person chose a menu item. Returns the unsubscribe. */
  onMenuCommand(cb: (command: MenuCommand) => void): () => void;
  /** Tell the menu bar what's on screen, so items grey out and tick. */
  setMenuState(state: MenuState): void;
}
