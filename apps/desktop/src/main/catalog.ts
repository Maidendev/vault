import { catalogEntrySchema, type CatalogEntry } from "@maiden-vault/core";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";

// The catalog: one row for every file in the folders the person switched Indexing on for.
// It is SQLite in the app's own data folder (`catalog.db`), using the SQLite that comes
// with Node and Electron, so there is no native module to build.
//
// The catalog is a cache. It holds nothing that can't be read from the drives again, so a
// catalog that is damaged or from an older layout is thrown away and started afresh, and
// deleting the file loses nothing.

/** Raise this when the tables change: an older catalog is then rebuilt from the drives. */
const LAYOUT = 1;

const TABLES = `
  create table entries (
    id integer primary key,
    volume_id text not null,
    path text not null,
    name text not null,
    kind text not null,
    size integer not null,
    mtime_ms integer not null,
    fingerprint text not null,
    seen integer not null,
    unique (volume_id, path)
  );
  create index entries_fingerprint on entries (fingerprint);
  create virtual table entries_fts using fts5 (name, content = 'entries', content_rowid = 'id');
  create trigger entries_added after insert on entries begin
    insert into entries_fts (rowid, name) values (new.id, new.name);
  end;
  create trigger entries_removed after delete on entries begin
    insert into entries_fts (entries_fts, rowid, name) values ('delete', old.id, old.name);
  end;
  create trigger entries_renamed after update of name on entries begin
    insert into entries_fts (entries_fts, rowid, name) values ('delete', old.id, old.name);
    insert into entries_fts (rowid, name) values (new.id, new.name);
  end;
`;

/** "This row is the folder `root` or somewhere under it." Parameters: volume, root, root, root, root. */
const UNDER = `volume_id = ? and (? = '' or path = ? or substr(path, 1, length(?) + 1) = ? || '/')`;
const COLUMNS = `volume_id as volumeId, path, name, kind, size, mtime_ms as mtimeMs, fingerprint`;

export interface Catalog {
  /** A number for one pass over a folder; rows it writes are marked with it. */
  beginPass(): number;
  /** Add or bring up to date the rows for some files, as one step. */
  upsert(rows: readonly CatalogEntry[], pass: number): void;
  /** The pass reached the end: rows under the folder it didn't see are files that are gone. Returns how many were dropped. */
  endPass(volumeId: string, root: string, pass: number): number;
  /** Forget every row under a folder (Indexing was stopped for it). */
  removeRoot(volumeId: string, root: string): number;
  /** How many files are known, in everything or under one folder. */
  count(under?: { volumeId: string; root: string }): number;
  /** Files whose name has every word of `text` (a word may be the start of a longer one). */
  searchNames(text: string, limit: number): CatalogEntry[];
  /** The files with this fingerprint: the same file, wherever it has been moved or renamed to. */
  byFingerprint(fingerprint: string): CatalogEntry[];
  /** The files of one kind in a folder and under it. */
  under(volumeId: string, root: string, kind: CatalogEntry["kind"], limit: number): CatalogEntry[];
  /** Is this exact file (same place, same size and time) in the catalog? */
  has(volumeId: string, path: string, fingerprint: string): boolean;
  close(): void;
}

function prepare(db: DatabaseSync): void {
  db.exec("pragma journal_mode = wal; pragma synchronous = normal;");
  const row = db.prepare("pragma user_version").get() as { user_version?: number } | undefined;
  const has = db
    .prepare("select count(*) as n from sqlite_master where name = 'entries'")
    .get() as {
    n: number;
  };
  if (row?.user_version === LAYOUT && has.n === 1) return;
  db.exec(`
    drop trigger if exists entries_added;
    drop trigger if exists entries_removed;
    drop trigger if exists entries_renamed;
    drop table if exists entries_fts;
    drop table if exists entries;
  `);
  db.exec(TABLES);
  db.exec(`pragma user_version = ${LAYOUT}`);
}

function open(file: string | null): DatabaseSync {
  if (file === null) {
    const db = new DatabaseSync(":memory:");
    prepare(db);
    return db;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    const db = new DatabaseSync(file);
    try {
      prepare(db);
      return db;
    } catch (e) {
      db.close();
      throw e;
    }
  } catch {
    // Damaged, or not a catalog at all: it is only a cache, so start again.
    for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(file + suffix, { force: true });
    const db = new DatabaseSync(file);
    prepare(db);
    return db;
  }
}

/** The person's words as a full-text query: every word must be there, as a whole word or its start. */
function matchQuery(text: string): string | null {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
  if (words.length === 0) return null;
  return words
    .slice(0, 12)
    .map((word) => `"${word}"*`)
    .join(" ");
}

/** Open the catalog at `file`; null keeps it in memory (tests). */
export function openCatalog(file: string | null): Catalog {
  const db = open(file);
  const statement = (sql: string): StatementSync => db.prepare(sql);
  const touch = statement(
    "update entries set seen = ? where volume_id = ? and path = ? and size = ? and mtime_ms = ?",
  );
  const write = statement(`
    insert into entries (volume_id, path, name, kind, size, mtime_ms, fingerprint, seen)
    values (?, ?, ?, ?, ?, ?, ?, ?)
    on conflict (volume_id, path) do update set
      name = excluded.name, kind = excluded.kind, size = excluded.size,
      mtime_ms = excluded.mtime_ms, fingerprint = excluded.fingerprint, seen = excluded.seen
  `);
  const sweep = statement(`delete from entries where ${UNDER} and seen <> ?`);
  const forget = statement(`delete from entries where ${UNDER}`);
  const countAll = statement("select count(*) as n from entries");
  const countUnder = statement(`select count(*) as n from entries where ${UNDER}`);
  const search = statement(`
    select ${COLUMNS} from entries
    where id in (select rowid from entries_fts where entries_fts match ?)
    order by name, path limit ?
  `);
  const sameFile = statement(
    `select ${COLUMNS} from entries where fingerprint = ? order by path limit 100`,
  );
  const ofKind = statement(
    `select ${COLUMNS} from entries where ${UNDER} and kind = ? order by path limit ?`,
  );
  const exact = statement(
    "select 1 as n from entries where volume_id = ? and path = ? and fingerprint = ?",
  );
  const newest = statement("select coalesce(max(seen), 0) as n from entries").get() as {
    n: number;
  };
  let lastPass = newest.n;
  let closed = false;

  const rows = (found: unknown[]): CatalogEntry[] =>
    found.flatMap((row) => {
      const parsed = catalogEntrySchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });

  return {
    // The clock keeps numbers from being used twice across restarts, even after the rows
    // of the newest pass have been removed; "+ 1" keeps two passes in one millisecond apart.
    beginPass: () => {
      lastPass = Math.max(lastPass + 1, Date.now());
      return lastPass;
    },

    upsert(list, pass) {
      if (closed || list.length === 0) return;
      db.exec("begin");
      try {
        for (const row of list) {
          // An unchanged file only has its mark moved on: no rewrite, no full-text work.
          const same = touch.run(pass, row.volumeId, row.path, row.size, row.mtimeMs);
          if (Number(same.changes) === 0) {
            write.run(
              row.volumeId,
              row.path,
              row.name,
              row.kind,
              row.size,
              row.mtimeMs,
              row.fingerprint,
              pass,
            );
          }
        }
        db.exec("commit");
      } catch (e) {
        db.exec("rollback");
        throw e;
      }
    },

    endPass: (volumeId, root, pass) =>
      closed ? 0 : Number(sweep.run(volumeId, root, root, root, root, pass).changes),

    removeRoot: (volumeId, root) =>
      closed ? 0 : Number(forget.run(volumeId, root, root, root, root).changes),

    count(under) {
      if (closed) return 0;
      const row = (
        under
          ? countUnder.get(under.volumeId, under.root, under.root, under.root, under.root)
          : countAll.get()
      ) as { n: number };
      return row.n;
    },

    searchNames(text, limit) {
      const query = matchQuery(text);
      if (closed || query === null) return [];
      return rows(search.all(query, Math.max(1, Math.min(limit, 5000))));
    },

    byFingerprint: (fingerprint) => (closed ? [] : rows(sameFile.all(fingerprint))),

    under: (volumeId, root, kind, limit) =>
      closed ? [] : rows(ofKind.all(volumeId, root, root, root, root, kind, Math.max(1, limit))),

    has: (volumeId, filePath, fingerprint) =>
      !closed && exact.get(volumeId, filePath, fingerprint) !== undefined,

    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}
