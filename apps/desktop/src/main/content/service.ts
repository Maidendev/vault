import {
  CONTENT_MAX_UPLOAD_BYTES,
  SourceError,
  clipProblem,
  coveringIndex,
  estimateCopyBytes,
  storageUsdPerMonth,
  tlReasonText,
  type CatalogEntry,
  type ContentClipRow,
  type ContentControl,
  type ContentEstimate,
  type ContentFileRow,
  type ContentStatus,
  type EntryRef,
  type IndexedFolderStatus,
} from "@maiden-vault/core";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Catalog } from "../catalog";
import type { ClipInspection, ContentCopyJob } from "./ffmpeg";
import type { ContentStore } from "./store";
import { TwelveLabsError, type TwelveLabs } from "./twelvelabs";

// Content search: sending small copies of clips to Twelve Labs so they can be found by
// what is in them (docs/plan/INTEGRATIONS.md section 4).
//
// Nothing leaves the computer unless all of these are true: this copy of Vault was built
// with the key; the person switched Indexing on for the folder; they opened the estimate
// for it (clips, hours, upload size, monthly cost) and pressed Send. Then, one clip at a
// time: make a small copy in the app's own folder → upload it → remove the copy → wait for
// Twelve Labs to check and index it. The person's files are only read.
//
// A clip is followed by a key made from its content, so a file that is renamed, moved or
// copied is the same clip and is never sent twice. When a clip's file is gone from every
// indexed folder (or Indexing is stopped for its folder), the stored copy is removed from
// Twelve Labs, so nothing is kept and billed for a file that is no longer there.
//
// No Electron imports: tested with a pretend Twelve Labs and real temp folders.

const LOCAL = "local";
const MAX_CLIPS = 100_000;
const MEASURE_AT_ONCE = 3;
const EDGE_BYTES = 64 * 1024;
const MAX_ATTEMPTS = 3;
const MAX_POLL_MS = 5 * 60_000;
/** Refusals that mean every further clip would be refused too. */
const STOP_CODES = new Set([
  "asset_storage_limit_exceeded",
  "workload_allowance_exhausted",
  "usage_limit_exceeded",
]);
const NOT_HERE = "Content search isn't part of this copy of Maiden Vault";

export interface ContentHooks {
  /** How many clips in this folder have a copy at Twelve Labs. */
  sentUnder(folder: EntryRef): number;
  /** Indexing was stopped for the folder: its clips' stored copies are removed. */
  forget(folder: EntryRef): Promise<void>;
  /** A full pass over an indexed folder ended: clips whose files are gone are removed. */
  passEnded(folder: EntryRef): void;
}

export interface ContentService extends ContentHooks {
  status(): ContentStatus;
  /** What sending this folder's clips would mean. Reads files; sends nothing. */
  estimate(folder: EntryRef): Promise<ContentEstimate>;
  /** The person read the estimate and pressed Send. */
  send(folder: EntryRef): Promise<{ queued: number }>;
  control(action: ContentControl): ContentStatus;
  /** Pick up where sending left off (called once when the app starts). */
  resume(): Promise<void>;
  /** Resolves when nothing is being measured, sent or removed. For tests. */
  idle(): Promise<void>;
  /** The app is closing. */
  stop(): void;
}

export interface ContentDeps {
  platform: NodeJS.Platform;
  /** Null in a copy built without the key: everything here is then off. */
  api: TwelveLabs | null;
  store: ContentStore | null;
  catalog: Catalog | null;
  /** A file or folder on a connected drive, as a real path. */
  resolve(ref: EntryRef): Promise<{ abs: string }>;
  indexed(): Promise<IndexedFolderStatus[]>;
  inspect(absPath: string): Promise<ClipInspection | null>;
  makeCopy(job: ContentCopyJob): Promise<void>;
  /** The app's own folder for the copy while it is uploaded. */
  tempDir: string;
  /** Something the page shows has changed. */
  changed?(): void;
  /** How long between looks at a clip Twelve Labs is working on; doubles each time. */
  pollMs?: number;
  /** How long to wait after Twelve Labs couldn't be reached. */
  retryMs?: number;
}

const OFF: ContentStatus = {
  available: false,
  paused: false,
  waiting: 0,
  working: 0,
  ready: 0,
  failed: 0,
  storedBytes: 0,
  current: null,
  note: null,
};

/** A key for a file's content: the same for a copy, a rename or a move; different for different footage. */
export async function contentKeyOf(absPath: string, size: number): Promise<string> {
  const hash = createHash("sha256").update(`${size}\n`);
  const handle = await fs.open(absPath, "r");
  try {
    const head = Buffer.alloc(Math.min(EDGE_BYTES, size));
    await handle.read(head, 0, head.length, 0);
    hash.update(head);
    if (size > EDGE_BYTES) {
      const tail = Buffer.alloc(Math.min(EDGE_BYTES, size - EDGE_BYTES));
      await handle.read(tail, 0, tail.length, size - tail.length);
      hash.update(tail);
    }
  } finally {
    await handle.close();
  }
  return hash.digest("hex").slice(0, 40);
}

const fingerprintOf = (stats: { size: number; mtimeMs: number }) =>
  `${stats.size}:${Math.round(stats.mtimeMs)}`;
const refOf = (volumeId: string, relPath: string): EntryRef => ({
  sourceId: LOCAL,
  volumeId,
  path: relPath,
});

export function createContentService(deps: ContentDeps): ContentService {
  const caseless = deps.platform !== "linux";
  const pollMs = deps.pollMs ?? 15_000;
  const retryMs = deps.retryMs ?? 60_000;

  if (deps.api === null || deps.store === null || deps.catalog === null) {
    const refuse = () => Promise.reject(new SourceError("notImplemented", NOT_HERE));
    return {
      status: () => OFF,
      estimate: refuse,
      send: refuse,
      control: () => OFF,
      resume: async () => undefined,
      idle: async () => undefined,
      stop: () => undefined,
      sentUnder: () => 0,
      forget: async () => undefined,
      passEnded: () => undefined,
    };
  }

  const api: TwelveLabs = deps.api;
  const store: ContentStore = deps.store;
  const catalog: Catalog = deps.catalog;

  let paused = store.meta("paused") === "1";
  /** Set when Twelve Labs refuses the key or the allowance is used up: nothing more is sent. */
  let blocked = false;
  let note: string | null = null;
  let stopped = false;
  let current: ContentStatus["current"] = null;
  let copying: AbortController | null = null;
  let running: Promise<void> | null = null;
  let retryTimer: NodeJS.Timeout | null = null;
  let wake: (() => void) | null = null;
  /** When each waiting clip is next looked at, and how many times it has been. */
  const due = new Map<string, { at: number; tries: number }>();
  /** Clips whose drive isn't connected right now: left in the queue, skipped this run. */
  const offline = new Set<string>();
  const measuring = new Map<string, Promise<void>>();
  let sweeping: Promise<void> = Promise.resolve();

  const changed = () => deps.changed?.();

  // --- measuring and the estimate ----------------------------------------------------------

  const measured = (row: CatalogEntry): ContentFileRow | null => {
    const file = store.file(row.volumeId, row.path);
    return file && file.fingerprint === row.fingerprint ? file : null;
  };

  async function measure(row: CatalogEntry): Promise<void> {
    let key = `unread-${createHash("sha256").update(`${row.volumeId}\n${row.path}`).digest("hex").slice(0, 32)}`;
    let facts: ClipInspection | null;
    try {
      const { abs } = await deps.resolve(refOf(row.volumeId, row.path));
      key = await contentKeyOf(abs, row.size);
      facts = await deps.inspect(abs);
    } catch {
      facts = null;
    }
    store.putFile({
      volumeId: row.volumeId,
      path: row.path,
      fingerprint: row.fingerprint,
      key,
      name: row.name,
      seconds: facts?.seconds ?? null,
      width: facts?.width ?? null,
      height: facts?.height ?? null,
      hasAudio: facts?.hasAudio ?? false,
      hdr: facts?.hdr ?? null,
      problem: facts ? clipProblem(facts) : "Couldn't be read",
    });
  }

  function summarize(folder: EntryRef, rows: CatalogEntry[], busy: boolean) {
    const seen = new Set<string>();
    const left = new Map<string, number>();
    const toSend: ContentFileRow[] = [];
    let measuredCount = 0;
    let sent = 0;
    let seconds = 0;
    let uploadBytes = 0;
    const leave = (reason: string) => left.set(reason, (left.get(reason) ?? 0) + 1);
    for (const row of rows) {
      const file = measured(row);
      if (!file) continue;
      measuredCount += 1;
      if (seen.has(file.key)) continue; // the same clip in two places is sent once
      seen.add(file.key);
      if (file.problem !== null || file.seconds === null) {
        leave(file.problem ?? "Couldn't be read");
        continue;
      }
      const clip = store.clip(file.key);
      if (clip?.state === "removing") {
        leave("Being removed from Twelve Labs; try again in a minute");
        continue;
      }
      if (clip && clip.state !== "failed") {
        sent += 1;
        continue;
      }
      toSend.push(file);
      seconds += file.seconds;
      uploadBytes += estimateCopyBytes(file.seconds);
    }
    const estimate: ContentEstimate = {
      folder,
      measuring: busy,
      found: rows.length,
      measured: measuredCount,
      clips: toSend.length,
      seconds,
      uploadBytes,
      monthlyUsd: storageUsdPerMonth(uploadBytes),
      sent,
      left: [...left.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 50),
    };
    return { estimate, toSend };
  }

  /** The folder's video files, and whether the numbers are still coming in. */
  async function look(folder: EntryRef) {
    if (folder.sourceId !== LOCAL) throw new SourceError("invalid", "Not a local folder");
    const cover = coveringIndex(await deps.indexed(), folder, caseless);
    if (!cover) throw new SourceError("invalid", "Switch Indexing on for this folder first");
    await deps.resolve(folder); // a drive that isn't connected says so here
    const rows = catalog.under(folder.volumeId, folder.path, "video", MAX_CLIPS);
    const pending = rows.filter((row) => !measured(row));
    const jobKey = `${folder.volumeId}\n${folder.path}`;
    if (pending.length > 0 && !measuring.has(jobKey) && !stopped) {
      let next = 0;
      const worker = async () => {
        while (next < pending.length && !stopped) {
          const row = pending[next];
          next += 1;
          if (row) await measure(row).catch(() => undefined);
        }
      };
      const job = Promise.all(Array.from({ length: MEASURE_AT_ONCE }, worker))
        .then(() => undefined)
        .finally(() => {
          measuring.delete(jobKey);
          changed();
        });
      measuring.set(jobKey, job);
    }
    return summarize(folder, rows, cover.scanning || measuring.has(jobKey));
  }

  // --- sending -----------------------------------------------------------------------------

  /** A file that still holds this clip, on a drive that is connected. */
  async function liveFile(
    key: string,
  ): Promise<
    { kind: "found"; abs: string; file: ContentFileRow } | { kind: "offline" } | { kind: "gone" }
  > {
    let unreachable = false;
    for (const file of store.filesForKey(key)) {
      try {
        const { abs } = await deps.resolve(refOf(file.volumeId, file.path));
        const stats = await fs.lstat(abs).catch(() => null);
        if (stats?.isFile() && fingerprintOf(stats) === file.fingerprint) {
          return { kind: "found", abs, file };
        }
      } catch (e) {
        if (e instanceof SourceError && e.code === "offline") unreachable = true;
      }
    }
    return unreachable ? { kind: "offline" } : { kind: "gone" };
  }

  /** One index for this installation, made the first time something is sent. */
  async function indexId(): Promise<string> {
    const known = store.meta("indexId");
    if (known) return known;
    for (let attempt = 0; ; attempt += 1) {
      let install = store.meta("installId");
      if (!install) {
        install = randomUUID();
        store.setMeta("installId", install);
      }
      try {
        const made = await api.createIndex(`vault-${install}`);
        store.setMeta("indexId", made);
        return made;
      } catch (e) {
        // The name is taken: an earlier try made it and the answer was lost. Start a
        // fresh name once instead of guessing which index that was.
        if (e instanceof TwelveLabsError && e.status === 409 && attempt === 0) {
          store.setMeta("installId", randomUUID());
          continue;
        }
        throw e;
      }
    }
  }

  const pollSoon = (key: string): void => {
    due.set(key, { at: Date.now() + pollMs, tries: 0 });
  };
  const pollLater = (key: string): void => {
    const tries = (due.get(key)?.tries ?? 0) + 1;
    due.set(key, { at: Date.now() + Math.min(pollMs * 2 ** tries, MAX_POLL_MS), tries });
  };
  const isDue = (key: string) => (due.get(key)?.at ?? 0) <= Date.now();

  /** The clip won't be searchable: say why, and don't leave a copy stored for nothing. */
  async function fail(clip: ContentClipRow, reason: string): Promise<void> {
    let assetId = clip.assetId;
    if (assetId) {
      try {
        await api.deleteAsset(assetId);
        assetId = null;
      } catch {
        // Kept on the row: the next try for this clip removes it first.
      }
    }
    due.delete(clip.key);
    store.setClip(clip.key, {
      state: "failed",
      error: reason.slice(0, 300),
      assetId,
      indexedAssetId: null,
      bytesSent: assetId ? clip.bytesSent : 0,
    });
  }

  async function upload(clip: ContentClipRow): Promise<void> {
    const live = await liveFile(clip.key);
    if (live.kind === "offline") {
      offline.add(clip.key);
      return;
    }
    if (live.kind === "gone") {
      // The file was removed or changed before its turn came. Nothing was sent for it.
      if (clip.assetId) store.setClip(clip.key, { state: "removing" });
      else store.dropClip(clip.key);
      return;
    }
    // Made before the copy, so a refused key or a full account stops things before any work.
    await indexId();
    if (clip.assetId) {
      // Left over from a try that failed part-way.
      await api.deleteAsset(clip.assetId);
      store.setClip(clip.key, { assetId: null, indexedAssetId: null, bytesSent: 0 });
    }

    const seconds = live.file.seconds ?? clip.seconds;
    const output = path.join(deps.tempDir, `${clip.key}.mp4`);
    await fs.mkdir(deps.tempDir, { recursive: true });
    copying = new AbortController();
    current = { name: clip.name, step: "copying", progress: 0 };
    store.setClip(clip.key, { state: "copying" });
    changed();
    try {
      await deps.makeCopy({
        input: live.abs,
        output,
        hasAudio: live.file.hasAudio,
        hdr: live.file.hdr,
        seconds,
        onProgress: (done) => {
          if (current) current = { ...current, progress: Math.max(0, Math.min(1, done)) };
        },
        signal: copying.signal,
      });
      const size = (await fs.stat(output)).size;
      if (size > CONTENT_MAX_UPLOAD_BYTES) throw new Error("The copy came out too large to send");
      if (stopped) throw new Error("stopped");
      current = { name: clip.name, step: "uploading", progress: null };
      store.setClip(clip.key, { state: "uploading" });
      changed();
      const assetId = await api.uploadAsset({
        file: output,
        // Twelve Labs is never told what the person called the file.
        filename: `${clip.key}.mp4`,
        vaultKey: clip.key,
        bytes: size,
        seconds,
      });
      store.setClip(clip.key, { state: "checking", assetId, bytesSent: size, error: null });
      pollSoon(clip.key);
    } finally {
      copying = null;
      current = null;
      // The copy never outlives the upload, whether it worked or not.
      await fs.rm(output, { force: true }).catch(() => undefined);
    }
  }

  async function poll(clip: ContentClipRow): Promise<void> {
    if (clip.state === "removing") {
      if (clip.assetId) await api.deleteAsset(clip.assetId);
      due.delete(clip.key);
      store.dropClip(clip.key);
      return;
    }
    if (!clip.assetId) return fail(clip, "The upload was lost");
    if (clip.state === "checking") {
      const asset = await api.getAsset(clip.assetId);
      if (asset.status === "failed") return fail(clip, tlReasonText(asset.code ?? "failed"));
      if (asset.status === "processing") return pollLater(clip.key);
      const indexedAssetId = await api.indexAsset(await indexId(), clip.assetId);
      store.setClip(clip.key, { state: "indexing", indexedAssetId });
      return pollSoon(clip.key);
    }
    if (!clip.indexedAssetId) return fail(clip, "The upload was lost");
    const item = await api.getIndexedAsset(await indexId(), clip.indexedAssetId);
    if (item.status === "failed") return fail(clip, tlReasonText(item.code ?? "failed"));
    if (item.status === "working") return pollLater(clip.key);
    due.delete(clip.key);
    store.setClip(clip.key, { state: "ready", error: null });
  }

  /** Try again later: after a pause, without spinning. */
  function later(ms: number) {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      offline.clear();
      kick();
    }, ms);
    retryTimer.unref();
  }

  /** Runs one step for one clip. Returns false when the whole run should stop for now. */
  async function step(clip: ContentClipRow, work: () => Promise<void>): Promise<boolean> {
    const sending = clip.state === "queued";
    const back = () => {
      if (sending && store.clip(clip.key)) store.setClip(clip.key, { state: "queued" });
    };
    try {
      await work();
      return true;
    } catch (e) {
      if (stopped) {
        back();
        return false;
      }
      if (!(e instanceof TwelveLabsError)) {
        // Something on this computer: the copy couldn't be made.
        await fail(clip, e instanceof Error ? e.message : "The copy couldn't be made");
        return true;
      }
      if (e.status === 401 || e.status === 403) {
        back();
        blocked = true;
        note = "Twelve Labs refused this copy of Maiden Vault. Update Maiden Vault to send clips.";
        return false;
      }
      if (STOP_CODES.has(e.code)) {
        back();
        blocked = true;
        note = `${tlReasonText(e.code)}. Nothing more is being sent.`;
        return false;
      }
      const passing =
        e.status === 0 || e.status === 429 || e.status >= 500 || e.code === "unreadable";
      if (passing) {
        back();
        const attempts = clip.attempts + 1;
        // Twelve Labs being away or busy isn't the clip's fault and doesn't count against it.
        if (e.status !== 0 && e.status !== 429 && attempts >= MAX_ATTEMPTS) {
          await fail(clip, "Twelve Labs couldn't take it after three tries");
          return true;
        }
        if (e.status !== 0 && e.status !== 429) store.setClip(clip.key, { attempts });
        note =
          e.status === 0
            ? "Twelve Labs can't be reached. Trying again in a minute."
            : "Twelve Labs is busy. Trying again shortly.";
        pollLater(clip.key);
        const wait =
          e.status === 429 && e.retryAfterSeconds !== null
            ? Math.min(Math.max(e.retryAfterSeconds * 1000, Math.min(5000, retryMs)), 300_000)
            : retryMs;
        later(wait);
        return false;
      }
      // Twelve Labs refused this clip.
      await fail(clip, tlReasonText(e.code));
      return true;
    }
  }

  async function run(): Promise<void> {
    for (;;) {
      if (stopped || blocked) return;
      let did = false;
      for (const clip of store.clipsIn(["removing", "checking", "indexing"], 1000)) {
        if (stopped) return;
        if (!isDue(clip.key)) continue;
        if (!(await step(clip, () => poll(clip)))) return;
        did = true;
      }
      if (!paused) {
        const next = store.clipsIn(["queued"], 200).find((clip) => !offline.has(clip.key));
        if (next) {
          if (!(await step(next, () => upload(next)))) return;
          did = true;
        }
      }
      if (did) {
        note = null;
        changed();
        continue;
      }
      const waiting = store.clipsIn(["removing", "checking", "indexing"], 1000);
      if (waiting.length === 0) {
        if (offline.size > 0) later(retryMs);
        return;
      }
      const soonest = Math.min(...waiting.map((clip) => due.get(clip.key)?.at ?? 0));
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(1, soonest - Date.now()));
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = null;
    }
  }

  function kick(): void {
    if (stopped) return;
    if (running) {
      wake?.();
      return;
    }
    running = run()
      .catch(() => undefined)
      .finally(() => {
        running = null;
        changed();
      });
  }

  // --- keeping up with files that go away --------------------------------------------------

  /**
   * After a full pass over a folder (or Stop Indexing for it): measured files that are no
   * longer in the catalog are forgotten. A file that only moved or was renamed is followed
   * to its new place. A clip with no file left has its stored copy removed.
   */
  async function sweep(folder: EntryRef): Promise<void> {
    const orphaned = new Set<string>();
    for (const file of store.filesUnder(folder.volumeId, folder.path)) {
      if (catalog.has(file.volumeId, file.path, file.fingerprint)) continue;
      for (const candidate of catalog.byFingerprint(file.fingerprint)) {
        if (store.file(candidate.volumeId, candidate.path)) continue;
        try {
          const { abs } = await deps.resolve(refOf(candidate.volumeId, candidate.path));
          if ((await contentKeyOf(abs, candidate.size)) !== file.key) continue;
          store.putFile({
            ...file,
            volumeId: candidate.volumeId,
            path: candidate.path,
            name: candidate.name,
          });
          break;
        } catch {
          // Can't be read right now: not proof that it is the same clip.
        }
      }
      store.dropFile(file.volumeId, file.path);
      orphaned.add(file.key);
    }
    let removing = false;
    for (const key of orphaned) {
      if (store.filesForKey(key).length > 0) continue;
      const clip = store.clip(key);
      if (!clip) continue;
      if (clip.assetId) {
        store.setClip(key, { state: "removing" });
        due.delete(key);
        removing = true;
      } else {
        store.dropClip(key);
      }
    }
    if (removing) kick();
    if (orphaned.size > 0) changed();
  }

  const queueSweep = (folder: EntryRef): Promise<void> => {
    sweeping = sweeping.then(() => sweep(folder)).catch(() => undefined);
    return sweeping;
  };

  return {
    status() {
      return { available: true, paused, ...store.totals(), current, note };
    },

    estimate: async (folder) => (await look(folder)).estimate,

    async send(folder) {
      const { estimate, toSend } = await look(folder);
      if (estimate.measuring) {
        throw new SourceError("invalid", "Still reading the clips. Try again in a moment.");
      }
      for (const file of toSend) {
        store.queueClip({ key: file.key, name: file.name, seconds: file.seconds ?? 0 });
      }
      if (toSend.length > 0) {
        blocked = false;
        note = null;
        kick();
      }
      changed();
      return { queued: toSend.length };
    },

    control(action) {
      if (action === "pause") {
        paused = true;
      } else {
        paused = false;
        blocked = false;
        note = null;
        offline.clear();
        if (action === "retry") store.requeueFailed();
      }
      store.setMeta("paused", paused ? "1" : "0");
      kick();
      changed();
      return { available: true, paused, ...store.totals(), current, note };
    },

    async resume() {
      store.requeueInFlight();
      // Copies left by a run that was cut short. This folder is Vault's own.
      await fs.rm(deps.tempDir, { recursive: true, force: true }).catch(() => undefined);
      if (store.clipsIn(["queued", "removing", "checking", "indexing"], 1).length > 0) kick();
    },

    async idle() {
      for (;;) {
        const jobs = [...measuring.values()];
        const active = running;
        await Promise.all([...jobs, sweeping, active]);
        if (retryTimer) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          continue;
        }
        if (measuring.size === 0 && running === null) return;
      }
    },

    stop() {
      stopped = true;
      copying?.abort();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      wake?.();
    },

    sentUnder(folder) {
      const keys = new Set<string>();
      for (const file of store.filesUnder(folder.volumeId, folder.path)) {
        if (!keys.has(file.key) && store.clip(file.key)?.assetId) keys.add(file.key);
      }
      return keys.size;
    },
    forget: (folder) => queueSweep(folder),
    passEnded: (folder) => void queueSweep(folder),
  };
}
