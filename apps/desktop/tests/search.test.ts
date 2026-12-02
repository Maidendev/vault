import { listPageSchema, type EntryRef } from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_SEARCH_OPTIONS,
  matchesTerms,
  searchDirectory,
  searchTerms,
  type SearchOptions,
} from "../src/main/fs/search";

// A throwaway folder in the OS temp directory stands in for a volume.
const mount = await fs.mkdtemp(path.join(os.tmpdir(), "vault-search-test-"));
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "test", path: p });
const find = (text: string, scope = "", over: Partial<SearchOptions> = {}) =>
  searchDirectory(path.join(mount, ...scope.split("/").filter(Boolean)), ref(scope), text, {
    ...DEFAULT_SEARCH_OPTIONS,
    limit: 100,
    ...over,
  });
const touch = async (rel: string, bytes = 10) => {
  const file = path.join(mount, ...rel.split("/"));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.alloc(bytes));
};

try {
  // The words of a search: every one has to be in the name, in any order, in any case.
  assert.deepEqual(searchTerms("  Flat  LINERS "), ["flat", "liners"]);
  assert.equal(matchesTerms("Flatliners - 1990.mp4", ["liners", "flat"]), true);
  assert.equal(matchesTerms("Flatliners - 1990.mp4", ["flat", "robocop"]), false);
  assert.equal(matchesTerms("anything", []), false, "an empty search matches nothing");

  await touch("Flatliners - 1990.mp4", 700);
  await touch("Day 03/A cam/A003_C012.mxf", 5);
  await touch("Day 03/B cam/B001_C004.mov", 5);
  await touch("Day 03/notes.pdf", 5);
  await touch("Stock/flat_lay_shot.mov", 5);
  await touch(".hidden/flat_secret.mov", 5);
  await touch("Thumbs.db", 5);
  await fs.mkdir(path.join(mount, "Day 03", "Flat cam"), { recursive: true });

  // Finds in the folder and everything under it, with references the page can use.
  const flat = await find("flat");
  listPageSchema.parse(flat);
  assert.deepEqual(flat.entries.map((e) => e.ref.path).sort(), [
    "Day 03/Flat cam",
    "Flatliners - 1990.mp4",
    "Stock/flat_lay_shot.mov",
  ]);
  assert.equal(flat.total, 3);
  assert.equal(flat.truncated, false);
  assert.equal(flat.entries[0]?.kind, "folder", "folders sort first, as in a listing");
  const clip = flat.entries.find((e) => e.name === "Flatliners - 1990.mp4");
  assert.equal(clip?.size, 700);
  assert.equal(clip?.kind, "video");
  assert.ok(clip && !Number.isNaN(Date.parse(clip.mtime)));

  // Dotfolders stay hidden, OS junk is never matched.
  assert.ok(!flat.entries.some((e) => e.ref.path.includes(".hidden")));
  assert.equal((await find("thumbs")).entries.length, 0);

  // Several words: all must match, in any order.
  assert.deepEqual((await find("cam day")).entries, [], "'day' is in the folder, not the name");
  assert.deepEqual(
    (await find("cam c012")).entries,
    [],
    "'cam' is in the folder's name, not the file's",
  );
  assert.deepEqual(
    (await find("c012 a003")).entries.map((e) => e.name),
    ["A003_C012.mxf"],
  );

  // Inside a subfolder, references still start at the drive.
  const inDay = await find("cam", "Day 03");
  assert.deepEqual(inDay.entries.map((e) => e.ref.path).sort(), [
    "Day 03/A cam",
    "Day 03/B cam",
    "Day 03/Flat cam",
  ]);
  assert.deepEqual(inDay.dir, ref("Day 03"));

  // Nothing found is an empty page, not an error.
  const none = await find("zzz-no-such-name");
  assert.deepEqual(none.entries, []);
  assert.equal(none.total, 0);
  assert.equal((await find("   ")).entries.length, 0, "blank search finds nothing");

  // Too many matches: the first ones, with truncated set.
  for (let i = 0; i < 12; i += 1) await touch(`many/take_${String(i).padStart(2, "0")}.mov`);
  const capped = await find("take", "", { limit: 5 });
  assert.equal(capped.entries.length, 5);
  assert.equal(capped.truncated, true);

  // A newer search ends an older walk early.
  const cancelled = await find("take", "", { isCancelled: () => true });
  assert.equal(cancelled.entries.length, 0);

  // A search never follows a link out of the folder.
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "vault-search-outside-"));
  try {
    await fs.writeFile(path.join(outside, "take_escape.mov"), "x");
    let linked = true;
    try {
      await fs.symlink(outside, path.join(mount, "link"), "junction");
    } catch {
      linked = false; // no permission to make links here
    }
    if (linked) {
      const viaLink = await find("escape");
      assert.equal(viaLink.entries.length, 0, "links and junctions are not followed");
    }
  } finally {
    await fs.rm(outside, { recursive: true, force: true });
  }

  console.log("search tests passed");
} finally {
  await fs.rm(mount, { recursive: true, force: true });
}
