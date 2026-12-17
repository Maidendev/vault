import {
  contentClipRowSchema,
  contentFileRowSchema,
  type ContentClipRow,
  type ContentClipState,
  type ContentFileRow,
} from "@maiden-vault/core";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// What content search remembers (`content.db` in the app's data folder): which files were
// measured, which clips were sent, and what Twelve Labs calls each one.
//
// Unlike the catalog this is not a cache. If it were lost, the copies already at
// Twelve Labs would stay there, billed, with nothing on this computer pointing at them.
// So a file that can't be opened is left exactly as it is and content search stays off;
// nothing here ever deletes it.

const LAYOUT = 1;

const TABLES = `
  create table if not exists meta (key text primary key, value text not null);
  create table if not exists files (
    volume_id text not null,
    path text not null,
    fingerprint text not null,
    key text not null,
    name text not null,
    seconds real,
    width integer,
    height integer,
    has_audio integer not null,
    hdr text,
    problem text,
    primary key (volume_id, path)
  );
  create index if not exists files_key on files (key);
  create table if not exists clips (
    key text primary key,
    state text not null,
    name text not null,
    seconds real not null,
    asset_id text,
    indexed_asset_id text,
    bytes_sent integer not null default 0,
    error text,
    attempts integer not null default 0,
    updated_at text not null
  );
  create index if not exists clips_state on clips (state);
`;

const UNDER = `volume_id = ? and (? = '' or path = ? or substr(path, 1, length(?) + 1) = ? || '/')`;
const FILE_COLUMNS = `volume_id as volumeId, path, fingerprint, key, name, seconds, width, height,
  has_audio as hasAudio, hdr, problem`;
const CLIP_COLUMNS = `key, state, name, seconds, asset_id as assetId,
  indexed_asset_id as indexedAssetId, bytes_sent as bytesSent, error, attempts,
  updated_at as updatedAt`;

export interface ContentTotals {
  waiting: number;
  working: number;
  ready: number;
  failed: number;
  storedBytes: number;
}

export type ClipPatch = Partial<
  Pick<ContentClipRow, "state" | "assetId" | "indexedAssetId" | "bytesSent" | "error" | "attempts">
>;

export interface ContentStore {
  meta(key: string): string | null;
  setMeta(key: string, value: string): void;
  file(volumeId: string, path: string): ContentFileRow | null;
  putFile(row: ContentFileRow): void;
  dropFile(volumeId: string, path: string): void;
  filesUnder(volumeId: string, root: string): ContentFileRow[];
  filesForKey(key: string): ContentFileRow[];
  clip(key: string): ContentClipRow | null;
  /** Put a clip in the queue (a failed one goes back in; what Twelve Labs called it is kept). */
  queueClip(clip: { key: string; name: string; seconds: number }): void;
  setClip(key: string, patch: ClipPatch): void;
  dropClip(key: string): void;
  /** Oldest first. */
  clipsIn(states: readonly ContentClipState[], limit: number): ContentClipRow[];
  /** Clips caught mid-send when the app closed go back in the queue. Returns how many. */
  requeueInFlight(): number;
  requeueFailed(): number;
  totals(): ContentTotals;
  close(): void;
}

/** Open the store at `file`; null keeps it in memory (tests). Throws if the file can't be used. */
export function openContentStore(file: string | null): ContentStore {
  if (file !== null) fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file ?? ":memory:");
  try {
    db.exec("pragma journal_mode = wal; pragma synchronous = full;");
    const version = (db.prepare("pragma user_version").get() as { user_version: number })
      .user_version;
    if (version !== 0 && version !== LAYOUT) {
      throw new Error(`content.db is layout ${version}; this copy of Maiden Vault reads ${LAYOUT}`);
    }
    db.exec(TABLES);
    db.exec(`pragma user_version = ${LAYOUT}`);
  } catch (e) {
    db.close();
    throw e;
  }

  const sql = (text: string) => db.prepare(text);
  const getMeta = sql("select value from meta where key = ?");
  const putMeta = sql(
    "insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value",
  );
  const getFile = sql(`select ${FILE_COLUMNS} from files where volume_id = ? and path = ?`);
  const writeFile = sql(`
    insert into files (volume_id, path, fingerprint, key, name, seconds, width, height, has_audio, hdr, problem)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    on conflict (volume_id, path) do update set
      fingerprint = excluded.fingerprint, key = excluded.key, name = excluded.name,
      seconds = excluded.seconds, width = excluded.width, height = excluded.height,
      has_audio = excluded.has_audio, hdr = excluded.hdr, problem = excluded.problem
  `);
  const removeFile = sql("delete from files where volume_id = ? and path = ?");
  const under = sql(`select ${FILE_COLUMNS} from files where ${UNDER} order by path`);
  const forKey = sql(`select ${FILE_COLUMNS} from files where key = ? order by path limit 200`);
  const getClip = sql(`select ${CLIP_COLUMNS} from clips where key = ?`);
  const queue = sql(`
    insert into clips (key, state, name, seconds, updated_at) values (?, 'queued', ?, ?, ?)
    on conflict (key) do update set
      state = 'queued', name = excluded.name, seconds = excluded.seconds, error = null,
      attempts = 0, updated_at = excluded.updated_at
  `);
  const removeClip = sql("delete from clips where key = ?");
  const inFlight = sql("update clips set state = 'queued' where state in ('copying', 'uploading')");
  const failedBack = sql(
    "update clips set state = 'queued', error = null, attempts = 0 where state = 'failed'",
  );
  const count = sql(
    "select state, count(*) as n, coalesce(sum(bytes_sent), 0) as bytes from clips group by state",
  );
  let closed = false;

  const fileRows = (found: unknown[]): ContentFileRow[] =>
    found.flatMap((raw) => {
      if (raw === undefined || raw === null) return [];
      const row = raw as Record<string, unknown>;
      const parsed = contentFileRowSchema.safeParse({ ...row, hasAudio: row.hasAudio === 1 });
      return parsed.success ? [parsed.data] : [];
    });
  const clipRows = (found: unknown[]): ContentClipRow[] =>
    found.flatMap((raw) => {
      const parsed = contentClipRowSchema.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    });

  return {
    meta(key) {
      const row = getMeta.get(key) as { value: string } | undefined;
      return row?.value ?? null;
    },
    setMeta: (key, value) => void putMeta.run(key, value),

    file: (volumeId, filePath) => fileRows([getFile.get(volumeId, filePath)])[0] ?? null,
    putFile(row) {
      const checked = contentFileRowSchema.parse(row);
      writeFile.run(
        checked.volumeId,
        checked.path,
        checked.fingerprint,
        checked.key,
        checked.name,
        checked.seconds,
        checked.width,
        checked.height,
        checked.hasAudio ? 1 : 0,
        checked.hdr,
        checked.problem,
      );
    },
    dropFile: (volumeId, filePath) => void removeFile.run(volumeId, filePath),
    filesUnder: (volumeId, root) => fileRows(under.all(volumeId, root, root, root, root)),
    filesForKey: (key) => fileRows(forKey.all(key)),

    clip: (key) => clipRows([getClip.get(key)])[0] ?? null,
    queueClip: ({ key, name, seconds }) =>
      void queue.run(key, name, seconds, new Date().toISOString()),
    setClip(key, patch) {
      const columns: Record<keyof ClipPatch, string> = {
        state: "state",
        assetId: "asset_id",
        indexedAssetId: "indexed_asset_id",
        bytesSent: "bytes_sent",
        error: "error",
        attempts: "attempts",
      };
      const names = (Object.keys(patch) as (keyof ClipPatch)[]).filter(
        (name) => patch[name] !== undefined,
      );
      if (names.length === 0) return;
      const sets = names.map((name) => `${columns[name]} = ?`).join(", ");
      const values = names.map((name) => patch[name] as string | number | null);
      db.prepare(`update clips set ${sets}, updated_at = ? where key = ?`).run(
        ...values,
        new Date().toISOString(),
        key,
      );
    },
    dropClip: (key) => void removeClip.run(key),
    clipsIn(states, limit) {
      if (states.length === 0) return [];
      const marks = states.map(() => "?").join(", ");
      return clipRows(
        db
          .prepare(
            `select ${CLIP_COLUMNS} from clips where state in (${marks}) order by updated_at, key limit ?`,
          )
          .all(...states, Math.max(1, Math.min(limit, 10_000))),
      );
    },
    requeueInFlight: () => Number(inFlight.run().changes),
    requeueFailed: () => Number(failedBack.run().changes),

    totals() {
      const totals: ContentTotals = { waiting: 0, working: 0, ready: 0, failed: 0, storedBytes: 0 };
      for (const raw of count.all()) {
        const row = raw as { state: string; n: number; bytes: number };
        if (row.state === "queued") totals.waiting += row.n;
        else if (row.state === "ready") totals.ready += row.n;
        else if (row.state === "failed") totals.failed += row.n;
        else if (row.state !== "removing") totals.working += row.n;
        totals.storedBytes += row.bytes;
      }
      return totals;
    },

    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
