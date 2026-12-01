import {
  BaseSource,
  SourceError,
  baseName,
  buildMediaUrl,
  kindForName,
  mayPlayNatively,
  type EntryRef,
  type IpcResult,
  type ListOptions,
  type ListPage,
  type PlaybackPlan,
  type ThumbSize,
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

  /**
   * An address the page can load a picture from. The main process draws and
   * caches the picture when the address is first requested, so asking is free.
   */
  override thumb(ref: EntryRef, size: ThumbSize): Promise<string> {
    return Promise.resolve(
      buildMediaUrl({ kind: "thumb", size, volumeId: ref.volumeId, path: ref.path }),
    );
  }

  /** Play it in the window if the container is one Chromium reads; otherwise it needs a proxy (not built yet). */
  override playable(ref: EntryRef): Promise<PlaybackPlan> {
    const name = baseName(ref.path);
    if (!mayPlayNatively(name, kindForName(name, false))) {
      return Promise.resolve({ kind: "proxy", url: null, ready: false });
    }
    return Promise.resolve({
      kind: "native",
      url: buildMediaUrl({ kind: "file", volumeId: ref.volumeId, path: ref.path }),
    });
  }
}
