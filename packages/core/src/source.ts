import type {
  ChangeEvent,
  Entry,
  EntryRef,
  JournalEntry,
  ListOptions,
  ListPage,
  MediaInfo,
  OrganizePlan,
  OrganizeRule,
  PlaybackPlan,
  PlayOptions,
  RenamePlan,
  RenameRule,
  SearchQuery,
  SequenceInfo,
  SourceErrorCode,
  ThumbSize,
  Volume,
} from "./schemas";

// The UI never touches the file system or the network. It talks to a Source.
// Desktop, web and phone differ only in which Sources they plug in
// (docs/plan/ARCHITECTURE.md "The Source interface").

export type Unsubscribe = () => void;

export interface Source {
  /** "local", "cloud", "relay:<deviceId>". */
  readonly id: string;
  listVolumes(): Promise<Volume[]>;
  /** Fires when a volume is mounted, ejected or changes; call listVolumes() again. */
  watchVolumes(cb: () => void): Unsubscribe;
  /** Paged, sorted, filtered. */
  list(dir: EntryRef, opts: ListOptions): Promise<ListPage>;
  stat(ref: EntryRef): Promise<Entry>;
  /** Cached. */
  probe(ref: EntryRef): Promise<MediaInfo>;
  /** A URL the UI can load. */
  thumb(ref: EntryRef, size: ThumbSize): Promise<string>;
  /**
   * How to play it. When a proxy has to be made this starts it and answers with
   * its progress; ask again (same arguments) to follow it to `ready`.
   */
  playable(ref: EntryRef, opts?: Partial<PlayOptions>): Promise<PlaybackPlan>;
  /** The run of numbered frames this image belongs to (plate.1001.dpx …), or null if it's on its own. */
  sequence(ref: EntryRef): Promise<SequenceInfo | null>;
  search(q: SearchQuery): Promise<ListPage>;
  /** Never touches disk. */
  planRename(refs: EntryRef[], rule: RenameRule): Promise<RenamePlan>;
  /** Never touches disk. */
  planOrganize(scope: EntryRef, rules: OrganizeRule[]): Promise<OrganizePlan>;
  /** Only with a plan the user has seen and approved. Writes the journal entry first. */
  apply(plan: RenamePlan | OrganizePlan): Promise<JournalEntry>;
  undo(journalId: string): Promise<void>;
  watch(dir: EntryRef, cb: (e: ChangeEvent) => void): Unsubscribe;
}

/** What a Source rejects with. `code` is safe to branch on; `message` is safe to show. */
export class SourceError extends Error {
  readonly code: SourceErrorCode;

  constructor(code: SourceErrorCode, message: string) {
    super(message);
    this.name = "SourceError";
    this.code = code;
  }
}

/**
 * A Source with every method that isn't built yet answering "notImplemented".
 * Real Sources extend it and fill methods in as the phases land.
 */
export abstract class BaseSource implements Source {
  abstract readonly id: string;
  abstract listVolumes(): Promise<Volume[]>;
  abstract watchVolumes(cb: () => void): Unsubscribe;
  abstract list(dir: EntryRef, opts: ListOptions): Promise<ListPage>;

  stat(): Promise<Entry> {
    return this.later("stat");
  }
  probe(ref: EntryRef): Promise<MediaInfo> {
    void ref;
    return this.later("probe");
  }
  // These two declare their parameters so a real Source can override them with
  // the same shape; the placeholder itself has no use for either.
  thumb(ref: EntryRef, size: ThumbSize): Promise<string> {
    void [ref, size];
    return this.later("thumb");
  }
  playable(ref: EntryRef, opts?: Partial<PlayOptions>): Promise<PlaybackPlan> {
    void [ref, opts];
    return this.later("playable");
  }
  /** Sources that can't see beside a file simply have no sequences. */
  sequence(ref: EntryRef): Promise<SequenceInfo | null> {
    void ref;
    return Promise.resolve(null);
  }
  search(q: SearchQuery): Promise<ListPage> {
    void q;
    return this.later("search");
  }
  planRename(refs: EntryRef[], rule: RenameRule): Promise<RenamePlan> {
    void [refs, rule];
    return this.later("planRename");
  }
  planOrganize(): Promise<OrganizePlan> {
    return this.later("planOrganize");
  }
  apply(plan: RenamePlan | OrganizePlan): Promise<JournalEntry> {
    void plan;
    return this.later("apply");
  }
  undo(): Promise<void> {
    return this.later("undo");
  }
  watch(): Unsubscribe {
    return () => {};
  }

  private later(method: string): Promise<never> {
    return Promise.reject(
      new SourceError("notImplemented", `${this.id}.${method} isn't built yet`),
    );
  }
}
