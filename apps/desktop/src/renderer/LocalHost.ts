import {
  SourceError,
  type EntryRef,
  type IpcResult,
  type MenuState,
  type OpenWithApp,
} from "@maiden-vault/core";
import type { VaultHost } from "@maiden-vault/ui";
import type { VaultBridge } from "../shared/bridge";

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

  startDrag(refs: EntryRef[]): void {
    this.bridge.startDrag(refs);
  }

  onNotice: VaultHost["onNotice"] = (cb) => this.bridge.onNotice(cb);
}
