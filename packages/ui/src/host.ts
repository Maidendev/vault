import type {
  ChosenFolder,
  EntryRef,
  MenuCommand,
  MenuState,
  Notice,
  OpenWithApp,
  SceneFolderPlan,
  SceneFoldersPreview,
  SceneFoldersResult,
  SceneSortPreview,
  SceneSortResult,
  IndexedFolderStatus,
  ContentControl,
  ContentEstimate,
  ContentStatus,
  IndexingAction,
  ScriptAttachment,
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
  /**
   * Collect: copy or move items into a new folder inside `parent`. The person confirms in a
   * dialog first. Resolves with the new folder, or null if they cancelled.
   */
  collect(
    refs: EntryRef[],
    parent: EntryRef,
    name: string,
    mode: TransferMode,
  ): Promise<EntryRef | null>;
  /** The system's folder picker, for a folder on a connected drive. Null if cancelled. */
  chooseFolder(): Promise<ChosenFolder | null>;
  /** The scripts attached to folders (a folder that holds a script's scene folders). */
  /** The folders and drives Indexing is switched on for, and how each is doing. */
  indexedFolders(): Promise<IndexedFolderStatus[]>;
  /** Switch Indexing on ("on"), pause it ("paused") or stop it ("off"). Touches no files. */
  setIndexing(folder: EntryRef, action: IndexingAction): Promise<IndexedFolderStatus[]>;
  /** Content search (finding clips by what is in them): is it part of this copy, and how sending is going. */
  contentStatus(): Promise<ContentStatus>;
  /** What sending a folder's clips to Twelve Labs would mean. Sends nothing. */
  contentEstimate(folder: EntryRef): Promise<ContentEstimate>;
  /** Send the folder's clips. Only called after the person has read the estimate. */
  contentSend(folder: EntryRef): Promise<{ queued: number }>;
  contentControl(action: ContentControl): Promise<ContentStatus>;
  scriptAttachments(): Promise<ScriptAttachment[]>;
  /** Forget which script a folder belongs to. Touches no files. */
  detachScript(folder: EntryRef): Promise<void>;
  /** One folder per scene of a script: what would be made. Changes nothing. */
  planSceneFolders(
    script: EntryRef,
    parent: EntryRef,
    template: string,
  ): Promise<SceneFoldersPreview>;
  /** Makes the folders of a plan the person has read, and attaches the script to the folder. */
  applySceneFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<SceneFoldersResult>;
  /** Which scene folder each item belongs in, and why. Changes nothing. */
  planSceneSort(parent: EntryRef, refs: EntryRef[] | null): Promise<SceneSortPreview>;
  /** Moves the rows the person left ticked into their scene folders. */
  applySceneSort(
    parent: EntryRef,
    moves: { item: EntryRef; folder: string }[],
  ): Promise<SceneSortResult>;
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
