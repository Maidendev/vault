import { SourceError, type EntryRef, type IpcResult, type MenuState } from "@maiden-vault/core";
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
}
