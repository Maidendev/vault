import {
  BaseSource,
  SourceError,
  type EntryRef,
  type IpcResult,
  type ListOptions,
  type ListPage,
  type Unsubscribe,
  type Volume,
} from "@maiden-vault/core";
import type { VaultBridge } from "../shared/bridge";

function unwrap<T>(result: IpcResult<T>): T {
  if (result.ok) return result.value;
  throw new SourceError(result.error.code, result.error.message);
}

/** This computer's drives and folders, through the preload bridge to the main process. */
export class LocalSource extends BaseSource {
  readonly id = "local";
  private readonly bridge: VaultBridge;

  constructor(bridge: VaultBridge) {
    super();
    this.bridge = bridge;
  }

  async listVolumes(): Promise<Volume[]> {
    return unwrap(await this.bridge.listVolumes());
  }

  watchVolumes(cb: () => void): Unsubscribe {
    return this.bridge.onVolumesChanged(cb);
  }

  async list(dir: EntryRef, opts: ListOptions): Promise<ListPage> {
    return unwrap(await this.bridge.list({ dir, opts }));
  }
}
