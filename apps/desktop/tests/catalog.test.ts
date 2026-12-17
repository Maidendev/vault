import type { CatalogEntry } from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openCatalog } from "../src/main/catalog";

// The catalog: rows for files in indexed folders, in SQLite. It is a cache, so the tests
// also check that a damaged one is thrown away and started again.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-catalog-test-"));
const file = path.join(root, "userData", "catalog.db");

const row = (p: string, size = 10, mtimeMs = 1_700_000_000_000): CatalogEntry => ({
  volumeId: "a",
  path: p,
  name: p.slice(p.lastIndexOf("/") + 1),
  kind: "video",
  size,
  mtimeMs,
  fingerprint: `${size}:${mtimeMs}`,
});
const paths = (list: CatalogEntry[]) => list.map((entry) => entry.path);

let catalog = openCatalog(file);
try {
  // ---------- Rows go in, and are counted by folder ----------
  const first = catalog.beginPass();
  catalog.upsert(
    [
      row("Project/day1/HL_Sc001_T01.mov", 11),
      row("Project/day1/HL_Sc002_T01.mov", 12),
      row("Project/day2/pier wide.mov", 13),
      row("Projector/other.mov", 14),
      row("top.mov", 15),
    ],
    first,
  );
  assert.equal(catalog.count(), 5);
  assert.equal(catalog.count({ volumeId: "a", root: "Project" }), 3);
  assert.equal(catalog.count({ volumeId: "a", root: "Project/day1" }), 2);
  assert.equal(catalog.count({ volumeId: "a", root: "" }), 5, 'the root "" is the whole drive');
  assert.equal(catalog.count({ volumeId: "b", root: "" }), 0);
  assert.equal(
    catalog.count({ volumeId: "a", root: "Proj" }),
    0,
    "a prefix of a name isn't a folder",
  );

  // ---------- Finding by name: whole words or the start of one, every word needed ----------
  assert.deepEqual(paths(catalog.searchNames("sc001", 50)), ["Project/day1/HL_Sc001_T01.mov"]);
  assert.deepEqual(paths(catalog.searchNames("hl t01", 50)), [
    "Project/day1/HL_Sc001_T01.mov",
    "Project/day1/HL_Sc002_T01.mov",
  ]);
  assert.deepEqual(paths(catalog.searchNames("PIER", 50)), ["Project/day2/pier wide.mov"]);
  assert.deepEqual(catalog.searchNames("pier tall", 50), []);
  assert.equal(catalog.searchNames("mov", 2).length, 2, "the limit holds");
  // Nothing the person types can break the query.
  const odd = ["", "   ", '"', "a OR b)", "name:x*", "-", "NEAR(", "'; drop table entries;--"];
  for (const text of odd) {
    assert.ok(Array.isArray(catalog.searchNames(text, 10)), `"${text}" is answered`);
  }
  assert.equal(catalog.count(), 5);

  // ---------- The same file under a new name is recognised by its fingerprint ----------
  const second = catalog.beginPass();
  assert.ok(second > first);
  catalog.upsert(
    [
      row("Project/day1/HL_Sc001_T01.mov", 11),
      row("Project/day1/renamed take.mov", 12), // was HL_Sc002_T01.mov
      row("Project/day2/pier wide.mov", 99, 1_800_000_000_000), // changed on disk
    ],
    second,
  );
  assert.equal(catalog.endPass("a", "Project", second), 1, "the old name is dropped");
  assert.deepEqual(paths(catalog.byFingerprint("12:1700000000000")), [
    "Project/day1/renamed take.mov",
  ]);
  assert.deepEqual(catalog.searchNames("sc002", 50), [], "the old name is no longer found");
  assert.deepEqual(paths(catalog.searchNames("renamed", 50)), ["Project/day1/renamed take.mov"]);
  assert.equal(catalog.byFingerprint("13:1700000000000").length, 0);
  assert.equal(catalog.byFingerprint("99:1800000000000")[0]?.size, 99);
  assert.equal(catalog.count(), 5, "rows outside the folder that was passed over are untouched");

  // ---------- Stopping indexing forgets only that folder ----------
  assert.equal(catalog.removeRoot("a", "Project"), 3);
  assert.deepEqual(paths(catalog.searchNames("mov", 50)).sort(), [
    "Projector/other.mov",
    "top.mov",
  ]);

  // ---------- It is kept on disk, and pass numbers carry on ----------
  catalog.close();
  catalog.close(); // closing twice is harmless
  assert.equal(catalog.count(), 0, "a closed catalog answers with nothing");
  catalog = openCatalog(file);
  assert.equal(catalog.count(), 2);
  assert.ok(catalog.beginPass() > second);
  assert.deepEqual(paths(catalog.searchNames("other", 5)), ["Projector/other.mov"]);

  // ---------- A damaged catalog is only a cache lost ----------
  catalog.close();
  for (const suffix of ["-wal", "-shm"]) await fs.rm(file + suffix, { force: true });
  await fs.writeFile(file, "this is not a database, it is a sentence that is long enough");
  catalog = openCatalog(file);
  assert.equal(catalog.count(), 0);
  catalog.upsert([row("top.mov")], catalog.beginPass());
  assert.equal(catalog.count(), 1);
} finally {
  catalog.close();
  await fs.rm(root, { recursive: true, force: true });
}

console.log("catalog: ok");
