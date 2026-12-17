import {
  SourceError,
  type ChosenFolder,
  type EntryRef,
  type IpcResult,
  type MenuState,
  type OpenWithApp,
  type SceneFolderPlan,
  type SceneFoldersPreview,
  type SceneFoldersResult,
  type SceneSortPreview,
  type SceneSortResult,
  type IndexedFolderStatus,
  type ContentControl,
  type ContentEstimate,
  type ContentStatus,
  type IndexingAction,
  type ScriptAttachment,
  type TransferControl,
  type TransferMode,
} from "@maiden-vault/core";
import type { VaultHost } from "@maiden-vault/ui";
import type { VaultBridge } from "../shared/bridge";

function unwrap<T>(result: IpcResult<T>): T {
  if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  return result.value;
}

function check(result: IpcResult<true>): void {
  if (!result.ok) throw new SourceError(result.error.code, result.error.message);
}

/** The native menu bar and the system's file manager, through the preload bridge. */
export class LocalHost implements VaultHost {
  readonly revealLabel: string;
  private readonly bridge: VaultBridge;

  constructor(bridge: VaultBridge) {
    this.bridge = bridge;
    this.revealLabel = bridge.platform === "darwin" ? "Reveal in Finder" : "Show in File Explorer";
  }

  onCommand: VaultHost["onCommand"] = (cb) => this.bridge.onMenuCommand(cb);

  setMenuState(state: MenuState): void {
    this.bridge.setMenuState(state);
  }

  async reveal(ref: EntryRef): Promise<void> {
    check(await this.bridge.reveal(ref));
  }

  async copyPath(ref: EntryRef): Promise<void> {
    check(await this.bridge.copyPath(ref));
  }

  async open(ref: EntryRef): Promise<void> {
    check(await this.bridge.open(ref));
  }

  async openWithApps(ref: EntryRef): Promise<OpenWithApp[]> {
    const result = await this.bridge.openWithList(ref);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
    return result.value;
  }

  async openWith(ref: EntryRef, appId: string): Promise<void> {
    check(await this.bridge.openWith(ref, appId));
  }

  async chooseApp(ref: EntryRef): Promise<void> {
    check(await this.bridge.chooseApp(ref));
  }

  async compress(refs: EntryRef[]): Promise<void> {
    const result = await this.bridge.compress(refs);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  }

  async dropFiles(dest: EntryRef, files: File[]): Promise<void> {
    // Only real files on disk have a path; anything else dragged in is ignored.
    const paths = files.map((file) => this.bridge.pathForFile(file)).filter((p) => p !== "");
    if (paths.length === 0) throw new SourceError("invalid", "Those aren't files on this computer");
    const result = await this.bridge.copyIn(dest, paths);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  }

  async transfer(refs: EntryRef[], dest: EntryRef, mode: TransferMode): Promise<void> {
    const result = await this.bridge.transfer(refs, dest, mode);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  }

  async deleteItems(refs: EntryRef[]): Promise<void> {
    const result = await this.bridge.trashItems(refs);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  }

  async collect(
    refs: EntryRef[],
    parent: EntryRef,
    name: string,
    mode: TransferMode,
  ): Promise<EntryRef | null> {
    const result = await this.bridge.collect(refs, parent, name, mode);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
    return result.value.folder;
  }

  async indexedFolders(): Promise<IndexedFolderStatus[]> {
    return unwrap(await this.bridge.indexedFolders());
  }

  async setIndexing(folder: EntryRef, action: IndexingAction): Promise<IndexedFolderStatus[]> {
    return unwrap(await this.bridge.setIndexing(folder, action));
  }

  async contentStatus(): Promise<ContentStatus> {
    return unwrap(await this.bridge.contentStatus());
  }

  async contentEstimate(folder: EntryRef): Promise<ContentEstimate> {
    return unwrap(await this.bridge.contentEstimate(folder));
  }

  async contentSend(folder: EntryRef): Promise<{ queued: number }> {
    return unwrap(await this.bridge.contentSend(folder));
  }

  async contentControl(action: ContentControl): Promise<ContentStatus> {
    return unwrap(await this.bridge.contentControl(action));
  }

  async scriptAttachments(): Promise<ScriptAttachment[]> {
    return unwrap(await this.bridge.scriptAttachments());
  }

  async detachScript(folder: EntryRef): Promise<void> {
    check(await this.bridge.detachScript(folder));
  }

  async planSceneFolders(
    script: EntryRef,
    parent: EntryRef,
    template: string,
  ): Promise<SceneFoldersPreview> {
    return unwrap(await this.bridge.planSceneFolders(script, parent, template));
  }

  async applySceneFolders(
    script: EntryRef,
    template: string,
    plan: SceneFolderPlan,
  ): Promise<SceneFoldersResult> {
    return unwrap(await this.bridge.applySceneFolders(script, template, plan));
  }

  async planSceneSort(parent: EntryRef, refs: EntryRef[] | null): Promise<SceneSortPreview> {
    return unwrap(await this.bridge.planSceneSort(parent, refs));
  }

  async applySceneSort(
    parent: EntryRef,
    moves: { item: EntryRef; folder: string }[],
  ): Promise<SceneSortResult> {
    return unwrap(await this.bridge.applySceneSort(parent, moves));
  }

  async chooseFolder(): Promise<ChosenFolder | null> {
    const result = await this.bridge.chooseFolder();
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
    return result.value;
  }

  controlTransfer(id: string, action: TransferControl["action"]): void {
    this.bridge.controlTransfer({ id, action });
  }

  onTransferProgress: VaultHost["onTransferProgress"] = (cb) => this.bridge.onTransferProgress(cb);

  startDrag(refs: EntryRef[]): void {
    this.bridge.startDrag(refs);
  }

  onNotice: VaultHost["onNotice"] = (cb) => this.bridge.onNotice(cb);
}
