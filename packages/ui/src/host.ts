import type {
  EntryRef,
  MenuCommand,
  MenuState,
  Notice,
  OpenWithApp,
  TransferControl,
  TransferMode,
  TransferProgress,
} from "@maiden-vault/core";

/**
 * What a desktop shell gives the UI besides files: the menu bar and the
 * system's file manager. Optional: the website has neither, and the UI works
 * without it (the same actions live in right-click menus and the toolbar).
 */
export interface VaultHost {
  /** The person chose a menu item. Returns the unsubscribe. */
  onCommand(cb: (command: MenuCommand) => void): () => void;
  /** Tell the menu what's on screen so items grey out and tick. */
  setMenuState(state: MenuState): void;
  reveal(ref: EntryRef): Promise<void>;
  copyPath(ref: EntryRef): Promise<void>;
  /** Open a file in its default app. Rejects with a readable message if it can't (a program, say). */
  open(ref: EntryRef): Promise<void>;
  /** The apps that can open this file, for "Open with". */
  openWithApps(ref: EntryRef): Promise<OpenWithApp[]>;
  openWith(ref: EntryRef, appId: string): Promise<void>;
  /** "Choose another program…": the system's own chooser. */
  chooseApp(ref: EntryRef): Promise<void>;
  /** Zip items from one folder beside them. Progress and the result arrive as notices. */
  compress(refs: EntryRef[]): Promise<void>;
  /** Copy files dropped from outside into a folder; the person confirms first. */
  dropFiles(dest: EntryRef, files: File[]): Promise<void>;
  /**
   * Copy or move items into a folder, from any drive to any drive. The person confirms in
   * a dialog first; progress arrives through `onTransferProgress`. Resolves when it ends.
   */
  transfer(refs: EntryRef[], dest: EntryRef, mode: TransferMode): Promise<void>;
  /** Delete: the items go to the Recycle Bin / Trash after the person confirms. */
  deleteItems(refs: EntryRef[]): Promise<void>;
  /** Pause, resume or cancel the running copy, move or delete. */
  controlTransfer(id: string, action: TransferControl["action"]): void;
  /** How the running copy, move or delete is going. Returns the unsubscribe. */
  onTransferProgress(cb: (progress: TransferProgress) => void): () => void;
  /** Start dragging items out to other apps (Explorer, Finder, Maiden, Premiere…). */
  startDrag(refs: EntryRef[]): void;
  /** Progress and results of zips and copies. Returns the unsubscribe. */
  onNotice(cb: (notice: Notice) => void): () => void;
  /** "Show in File Explorer" or "Reveal in Finder". */
  readonly revealLabel: string;
}
