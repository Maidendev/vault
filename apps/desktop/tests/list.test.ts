import {
  DEFAULT_LIST_OPTIONS,
  SourceError,
  listPageSchema,
  type EntryRef,
  type ListOptions,
} from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listDirectory, resolveInVolume, resolveRealInVolume } from "../src/main/fs/list";

// A throwaway folder in the OS temp directory stands in for a volume.
const mount = await fs.mkdtemp(path.join(os.tmpdir(), "vault-list-test-"));
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "test", path: p });
const opts = (over: Partial<ListOptions> = {}): ListOptions => ({
  ...DEFAULT_LIST_OPTIONS,
  ...over,
});
const list = (p: string, o: Partial<ListOptions> = {}) =>
  listDirectory(resolveInVolume(mount, p), ref(p), opts(o));
const isSourceError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

try {
  await fs.mkdir(path.join(mount, "Day 03", "A cam"), { recursive: true });
  await fs.mkdir(path.join(mount, "alpha"));
  await fs.writeFile(path.join(mount, "clip10.mov"), Buffer.alloc(3000));
  await fs.writeFile(path.join(mount, "clip2.mov"), Buffer.alloc(100));
  await fs.writeFile(path.join(mount, "Mix_5.1.wav"), Buffer.alloc(2000));
  await fs.writeFile(path.join(mount, "notes.pdf"), Buffer.alloc(10));
  await fs.writeFile(path.join(mount, ".hidden"), "x");
  await fs.writeFile(path.join(mount, ".DS_Store"), "x");
  await fs.writeFile(path.join(mount, "Thumbs.db"), "x");
  await fs.writeFile(path.join(mount, "._clip2.mov"), "x");
  await fs.writeFile(path.join(mount, "Day 03", "A cam", "A003_C012.mxf"), Buffer.alloc(5));

  // Top folder: junk and dotfiles hidden, folders first, natural name order.
  const top = await list("");
  listPageSchema.parse(top);
  assert.deepEqual(
    top.entries.map((e) => e.name),
    ["alpha", "Day 03", "clip2.mov", "clip10.mov", "Mix_5.1.wav", "notes.pdf"],
  );
  assert.deepEqual(
    top.entries.map((e) => e.kind),
    ["folder", "folder", "video", "video", "audio", "document"],
  );
  assert.deepEqual(
    top.entries.map((e) => e.size),
    [null, null, 100, 3000, 2000, 10],
  );
  assert.equal(top.total, 6);
  assert.equal(top.skipped, 0);
  assert.equal(top.nextCursor, null);
  assert.deepEqual(top.entries[2].ref, ref("clip2.mov"));
  assert.ok(!Number.isNaN(Date.parse(top.entries[2].mtime)));

  // Dotfiles on request; OS junk never.
  const hidden = await list("", { showHidden: true });
  assert.ok(hidden.entries.some((e) => e.name === ".hidden"));
  assert.ok(
    !hidden.entries.some((e) => [".DS_Store", "Thumbs.db", "._clip2.mov"].includes(e.name)),
  );

  // A folder inside a folder; refs stay relative to the volume, forward slashes.
  const deep = await list("Day 03/A cam");
  assert.deepEqual(
    deep.entries.map((e) => [e.name, e.kind, e.ref.path]),
    [["A003_C012.mxf", "video", "Day 03/A cam/A003_C012.mxf"]],
  );
  assert.equal((await list("alpha")).total, 0);

  // Paging.
  const first = await list("", { limit: 4 });
  assert.equal(first.entries.length, 4);
  assert.equal(first.total, 6);
  assert.ok(first.nextCursor);
  const second = await list("", { limit: 4, cursor: first.nextCursor });
  assert.deepEqual(
    second.entries.map((e) => e.name),
    ["Mix_5.1.wav", "notes.pdf"],
  );
  assert.equal(second.nextCursor, null);

  // Sorting by size needs every file's size; folders still lead.
  const bySize = await list("", { sort: { key: "size", dir: "desc" } });
  assert.deepEqual(
    bySize.entries.map((e) => e.name),
    ["alpha", "Day 03", "clip10.mov", "Mix_5.1.wav", "clip2.mov", "notes.pdf"],
  );

  // Filter by kind keeps folders.
  const audio = await list("", { kinds: ["audio"] });
  assert.deepEqual(
    audio.entries.map((e) => e.name),
    ["alpha", "Day 03", "Mix_5.1.wav"],
  );

  // Errors come back as SourceErrors people can read.
  await assert.rejects(() => list("no such folder"), isSourceError("notFound"));
  await assert.rejects(() => list("clip2.mov"), isSourceError("notFound"));

  // Nothing resolves outside the volume.
  assert.equal(resolveInVolume(mount, ""), mount);
  assert.equal(resolveInVolume(mount, "Day 03/A cam"), path.join(mount, "Day 03", "A cam"));
  for (const bad of ["..", "../x", "Day 03/../../x", "a\\..\\..\\x"]) {
    assert.throws(() => resolveInVolume(mount, bad), isSourceError("invalid"), bad);
  }
  if (process.platform === "win32") {
    assert.throws(() => resolveInVolume(mount, "C:"), isSourceError("invalid"));
    assert.throws(() => resolveInVolume(mount, "clip2.mov:stream"), isSourceError("invalid"));
  }

  // Symlinks are counted, not followed (skipped where the OS won't let a test make one).
  try {
    await fs.symlink(path.join(mount, "alpha"), path.join(mount, "link-to-alpha"), "dir");
    const withLink = await list("");
    assert.ok(!withLink.entries.some((e) => e.name === "link-to-alpha"));
    assert.equal(withLink.skipped, 1);
  } catch (e) {
    if (!(e instanceof Error) || !("code" in e) || e.code !== "EPERM") throw e;
  }

  // A link in the middle of a path must not lead off the drive. A junction needs no
  // special rights on Windows; elsewhere a directory symlink does the same job.
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "vault-outside-"));
  try {
    await fs.writeFile(path.join(outside, "secret.jpg"), "x");
    await fs.symlink(outside, path.join(mount, "Link"), "junction");
    await assert.rejects(resolveRealInVolume(mount, "Link"), isSourceError("invalid"));
    await assert.rejects(resolveRealInVolume(mount, "Link/secret.jpg"), isSourceError("invalid"));
    // The lexical check alone would have let it through; that is the hole this closes.
    assert.doesNotThrow(() => resolveInVolume(mount, "Link/secret.jpg"));
    // Ordinary paths still resolve, to their real location, and a missing one is "not found".
    assert.ok((await resolveRealInVolume(mount, "alpha")).endsWith("alpha"));
    assert.equal((await resolveRealInVolume(mount, "")).length > 0, true);
    await assert.rejects(resolveRealInVolume(mount, "nope/at/all"), isSourceError("notFound"));
  } catch (e) {
    if (!(e instanceof Error) || !("code" in e) || e.code !== "EPERM") throw e;
  } finally {
    await fs.rm(outside, { recursive: true, force: true });
  }

  // Windows names that don't mean what they say.
  if (process.platform === "win32") {
    for (const bad of ["a/...", "name. ", "trailing.", "CON", "nul.mp4", "a/COM1.txt"]) {
      assert.throws(() => resolveInVolume(mount, bad), isSourceError("invalid"), bad);
    }
    // A name that merely starts with dots is fine.
    assert.doesNotThrow(() => resolveInVolume(mount, "..foo/.bar"));
    assert.doesNotThrow(() => resolveInVolume(mount, "console.log"));
  }
} finally {
  await fs.rm(mount, { recursive: true, force: true });
}
