import {
  BaseSource,
  SourceError,
  baseName,
  buildMediaUrl,
  isFrameName,
  type EntryRef,
  type IpcResult,
  type JournalEntry,
  type ListOptions,
  type ListPage,
  type MediaInfo,
  type OrganizePlan,
  type PlayOptions,
  type PlaybackPlan,
  type RenamePlan,
  type RenameRule,
  type SearchQuery,
  type SequenceInfo,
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

  /**
   * The main process looks inside the file: the window plays it as it is when it
   * can, and otherwise makes a proxy. While one is being made this answers with its
   * progress; ask again to follow it.
   */
  override async playable(ref: EntryRef, opts: Partial<PlayOptions> = {}): Promise<PlaybackPlan> {
    return unwrap(
      await this.bridge.playable({
        ref,
        opts: { mode: opts.mode ?? "auto", frameRate: opts.frameRate ?? null },
      }),
    );
  }

  /** Everything inside the file (codec, size, frame rate, audio, timecode), read by the main process. */
  override async probe(ref: EntryRef): Promise<MediaInfo> {
    return unwrap(await this.bridge.probe(ref));
  }

  /** Names that match, in the folder and everything under it (read by the main process). */
  override async search(query: SearchQuery): Promise<ListPage> {
    return unwrap(await this.bridge.search(query));
  }

  /** What a batch rename would do. The main process reads folder names; nothing changes. */
  override async planRename(refs: EntryRef[], rule: RenameRule): Promise<RenamePlan> {
    return unwrap(await this.bridge.planRename(refs, rule));
  }

  /** Carries out a rename plan the person approved. Other kinds of plan aren't built yet. */
  override async apply(plan: RenamePlan | OrganizePlan): Promise<JournalEntry> {
    if ("rows" in plan) return unwrap(await this.bridge.applyRename(plan.rows));
    throw new SourceError("notImplemented", "Organizing files isn't built yet");
  }

  /** Other frames of the same sequence, if this image is one of a numbered run. */
  override async sequence(ref: EntryRef): Promise<SequenceInfo | null> {
    if (!isFrameName(baseName(ref.path))) return null;
    return unwrap(await this.bridge.sequence(ref));
  }
}
