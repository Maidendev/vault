import type {
  ChosenFolder,
  CollectResponse,
  EntryRef,
  Favorite,
  IpcResult,
  JournalEntry,
  ListPage,
  ListRequest,
  MediaInfo,
  MenuCommand,
  MenuState,
  Notice,
  OpenWithApp,
  PlayableRequest,
  PlaybackPlan,
  RenamePlan,
  RenamePlanRow,
  RenameRule,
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
  SearchQuery,
  SequenceInfo,
  TransferControl,
  TransferMode,
  TransferProgress,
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
  /** How to play a file or image sequence; starts a proxy when one is needed. Ask again to follow it. */
  playable(request: PlayableRequest): Promise<IpcResult<PlaybackPlan>>;
  /** Everything inside a media file: codec, size, frame rate, audio, timecode. */
  probe(ref: EntryRef): Promise<IpcResult<MediaInfo>>;
  /** The run of numbered frames around an image, or null if it's on its own. */
  sequence(ref: EntryRef): Promise<IpcResult<SequenceInfo | null>>;
  /** Files and folders whose names match, in a folder and everything under it. */
  search(query: SearchQuery): Promise<IpcResult<ListPage>>;
  /** What a batch rename would do. Nothing changes on disk. */
  planRename(refs: EntryRef[], rule: RenameRule): Promise<IpcResult<RenamePlan>>;
  /** Rename for real, from a plan the person has seen. */
  applyRename(rows: RenamePlanRow[]): Promise<IpcResult<JournalEntry>>;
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
  /** Open a file in its default app. */
  open(ref: EntryRef): Promise<IpcResult<true>>;
  /** The apps that can open a file. */
  openWithList(ref: EntryRef): Promise<IpcResult<OpenWithApp[]>>;
  openWith(ref: EntryRef, appId: string): Promise<IpcResult<true>>;
  /** Let the person pick any app, then open the file with it. */
  chooseApp(ref: EntryRef): Promise<IpcResult<true>>;
  /** Zip items from one folder into a new archive beside them. */
  compress(refs: EntryRef[]): Promise<IpcResult<{ ref: EntryRef }>>;
  /** Copy files (by their paths on this computer) into a folder, after the person confirms. */
  copyIn(
    dest: EntryRef,
    paths: string[],
  ): Promise<IpcResult<{ status: "copied" | "cancelled"; count: number }>>;
  /** Copy or move items into a folder, on any drive. The person confirms first; resolves when it ends. */
  transfer(
    refs: EntryRef[],
    dest: EntryRef,
    mode: TransferMode,
  ): Promise<IpcResult<{ status: "done" | "cancelled"; count: number }>>;
  /** Delete: move items to the Recycle Bin / Trash, after the person confirms. */
  trashItems(
    refs: EntryRef[],
  ): Promise<IpcResult<{ status: "trashed" | "cancelled"; count: number }>>;
  /** Collect: copy or move items into a new folder inside `parent`, after the person confirms. */
  collect(
    refs: EntryRef[],
    parent: EntryRef,
    name: string,
    mode: TransferMode,
  ): Promise<IpcResult<CollectResponse>>;
  /** The system's folder picker. Null when the person cancelled. */
  chooseFolder(): Promise<IpcResult<ChosenFolder | null>>;
  /** The scripts attached to folders. */
  /** The folders and drives Indexing is on for. */
  indexedFolders(): Promise<IpcResult<IndexedFolderStatus[]>>;
  /** Switch Indexing on, pause it or stop it for a folder. Returns the list afterwards. */
  setIndexing(folder: EntryRef, action: IndexingAction): Promise<IpcResult<IndexedFolderStatus[]>>;
  /** Content search: whether this copy has it, and how sending is going. */
  contentStatus(): Promise<IpcResult<ContentStatus>>;
  /** What sending a folder's clips would mean. Sends nothing. */
  contentEstimate(folder: EntryRef): Promise<IpcResult<ContentEstimate>>;
  /** Send the folder's clips, after the person has read the estimate. */
  contentSend(folder: EntryRef): Promise<IpcResult<{ queued: number }>>;
  contentControl(action: ContentControl): Promise<IpcResult<ContentStatus>>;
  scriptAttachments(): Promise<IpcResult<ScriptAttachment[]>>;
  detachScript(folder: EntryRef): Promise<IpcResult<true>>;
  /** One folder per scene: what would be made. Changes nothing. */
  planSceneFolders(
    script: EntryRef,
    parent: EntryRef,
    template: string,
  ): Promise<IpcResult<SceneFoldersPreview>>;
  applySceneFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<IpcResult<SceneFoldersResult>>;
  /** Which scene folder each item belongs in. Changes nothing. */
  planSceneSort(parent: EntryRef, refs: EntryRef[] | null): Promise<IpcResult<SceneSortPreview>>;
  applySceneSort(
    parent: EntryRef,
    moves: { item: EntryRef; folder: string }[],
  ): Promise<IpcResult<SceneSortResult>>;
  /** Pause, resume or cancel the running copy, move or delete. */
  controlTransfer(control: TransferControl): void;
  /** How the running copy, move or delete is going. Returns the unsubscribe. */
  onTransferProgress(cb: (progress: TransferProgress) => void): () => void;
  /** Begin dragging these items out to other apps. Call from a dragstart. */
  startDrag(refs: EntryRef[]): void;
  /** Progress and results of zips and copies. Returns the unsubscribe. */
  onNotice(cb: (notice: Notice) => void): () => void;
  /** The path of a file dropped onto the page ("" if it isn't a file on disk). */
  pathForFile(file: File): string;
}
