import type { Volume } from "@maiden-vault/core";

/** How one operating system lists its drives. */
export interface VolumeProvider {
  /** The full list. May take a moment (it asks the OS). */
  query(): Promise<Volume[]>;
  /** Something cheap that changes when a drive is mounted or ejected. */
  signature(): Promise<string>;
  /** The provider calls this when it has learned more and `query` would now answer differently. */
  onHint: (() => void) | null;
}

const SIGNATURE_POLL_MS = 1_000;
/** Free space drifts as files are written; re-read it now and then. */
const FULL_REFRESH_MS = 30_000;

/**
 * The drives on this computer, kept current. Watches for mounts and ejects by
 * polling a cheap signature once a second and only asks the OS for the full
 * list when it changes (and every 30 seconds for free space).
 */
export class VolumeService {
  private readonly provider: VolumeProvider;
  private volumes: Volume[] | null = null;
  private inflight: Promise<Volume[]> | null = null;
  private readonly listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | null = null;
  private lastSignature: string | null = null;
  private lastFullRefresh = 0;
  private running = false;

  constructor(provider: VolumeProvider) {
    this.provider = provider;
    this.provider.onHint = () => void this.refresh().catch(() => {});
  }

  /** The current list; asks the OS the first time. */
  list(): Promise<Volume[]> {
    return this.volumes ? Promise.resolve(this.volumes) : this.refresh();
  }

  /** Volume by id, from the list as last read. */
  find(id: string): Volume | null {
    return this.volumes?.find((v) => v.id === id) ?? null;
  }

  /** Asks the OS again. Listeners hear about it only if something changed. */
  refresh(): Promise<Volume[]> {
    this.inflight ??= this.provider
      .query()
      .then((next) => {
        const changed =
          this.volumes !== null && JSON.stringify(next) !== JSON.stringify(this.volumes);
        this.volumes = next;
        this.lastFullRefresh = Date.now();
        if (changed) for (const listener of this.listeners) listener();
        return next;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      try {
        const signature = await this.provider.signature();
        const mountsChanged = this.lastSignature !== null && signature !== this.lastSignature;
        this.lastSignature = signature;
        if (mountsChanged || Date.now() - this.lastFullRefresh > FULL_REFRESH_MS)
          await this.refresh();
      } catch (e) {
        console.warn("[volumes] refresh failed:", e instanceof Error ? e.message : e);
      }
      if (this.running) this.timer = setTimeout(() => void tick(), SIGNATURE_POLL_MS);
    };
    void tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
