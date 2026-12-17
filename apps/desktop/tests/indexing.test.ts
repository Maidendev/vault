import {
  SourceError,
  coveringIndex,
  indexedFoldersFileSchema,
  type EntryRef,
  type Volume,
} from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openCatalog } from "../src/main/catalog";
import { createFileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// Indexing is off until the person switches it on for a folder, and then covers only that
// folder. The files are real (a temp folder); nothing is opened, moved or changed.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-indexing-test-"));
const mount = path.join(root, "drive");
const indexFile = path.join(root, "userData", "indexed.json");
await fs.mkdir(mount);

const volume: Volume = {
  id: "a",
  name: "DRIVE-A",
  mountPath: mount,
  kind: "external",
  totalBytes: null,
  freeBytes: null,
  readOnly: false,
  ejectable: false,
};
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "a", path: p });
const write = async (rel: string, text: string) => {
  const abs = path.join(mount, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, text);
};
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;
/** Every file under the drive with its size and modified time: a pass must leave this alone. */
async function snapshot(dir = mount): Promise<string[]> {
  const out: string[] = [];
  for (const dirent of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, dirent.name);
    if (dirent.isDirectory()) out.push(...(await snapshot(abs)));
    else {
      const stats = await fs.lstat(abs);
      out.push(`${path.relative(mount, abs)}|${stats.size}|${stats.mtimeMs}`);
    }
  }
  return out.sort();
}

let changes = 0;
const catalog = openCatalog(null);
/** Every path the catalog knows (the test files all end in one of these). */
const known = () =>
  ["mov", "mp4", "jpg", "txt"]
    .flatMap((ext) => catalog.searchNames(ext, 100))
    .map((entry) => entry.path)
    .sort();
const makeOps = () =>
  createFileOps({
    catalog,
    platform: process.platform,
    volumes: { list: async () => [volume], find: (id) => (id === "a" ? volume : null) },
    journal: new Journal(path.join(root, "userData", "journal.jsonl")),
    confirm: async () => true,
    trash: async () => undefined,
    openDefault: async () => "",
    chooseMacApp: async () => null,
    notify: () => undefined,
    indexFile,
    indexingChanged: () => {
      changes += 1;
    },
  });
const ops = makeOps();

try {
  await write("Project/day1/A001.mov", "12345");
  await write("Project/day1/A002.mp4", "123");
  await write("Project/day1/notes.txt", "hello");
  await write("Project/day2/still.jpg", "12");
  await write("Project/.hidden/secret.mov", "1234567");
  await write("Other/B001.mov", "1");
  const before = await snapshot();

  // ---------- Nothing is indexed until asked ----------
  assert.deepEqual(await ops.listIndexedFolders(), []);
  await ops.resumeIndexing();
  await ops.indexingIdle();
  assert.equal(changes, 0, "no pass runs when nothing is switched on");

  // ---------- Refusals ----------
  await assert.rejects(ops.setIndexing(ref("Nope"), "on"), isError("notFound"));
  await assert.rejects(ops.setIndexing(ref("Project/day1/A001.mov"), "on"), isError("notFound"));
  await assert.rejects(ops.setIndexing(ref("Project"), "paused"), isError("invalid"));
  assert.deepEqual(await ops.listIndexedFolders(), []);

  // ---------- Switch on: only that folder is counted ----------
  const afterOn = await ops.setIndexing(ref("Project"), "on");
  assert.equal(afterOn.length, 1);
  assert.equal(afterOn[0]?.name, "Project");
  assert.equal(afterOn[0]?.state, "on");
  await ops.indexingIdle();
  const [project] = await ops.listIndexedFolders();
  assert.equal(project?.scanning, false);
  // Four files (the hidden folder is skipped; "Other" is outside): 5 + 3 + 5 + 2 bytes.
  assert.deepEqual(
    project?.scan && {
      files: project.scan.files,
      clips: project.scan.clips,
      bytes: project.scan.bytes,
    },
    { files: 4, clips: 3, bytes: 15 },
  );
  assert.equal(changes, 1);
  assert.deepEqual(await snapshot(), before, "a pass changes nothing on the drive");

  // ---------- The catalog has a row for each of those files, and no others ----------
  assert.deepEqual(known(), [
    "Project/day1/A001.mov",
    "Project/day1/A002.mp4",
    "Project/day1/notes.txt",
    "Project/day2/still.jpg",
  ]);
  const a001 = catalog.searchNames("A001", 5)[0];
  assert.equal(a001?.kind, "video");
  assert.equal(a001?.size, 5);
  // Renamed on the drive: after the next pass it is found at its new name, as the same file.
  await fs.rename(path.join(mount, "Project/day1/A001.mov"), path.join(mount, "Project/hero.mov"));
  await ops.setIndexing(ref("Project"), "paused");
  await ops.setIndexing(ref("Project"), "on");
  await ops.indexingIdle();
  assert.deepEqual(
    catalog.byFingerprint(a001?.fingerprint ?? "").map((entry) => entry.path),
    ["Project/hero.mov"],
  );
  assert.deepEqual(catalog.searchNames("A001", 5), [], "the old name is gone from the catalog");
  await fs.rename(path.join(mount, "Project/hero.mov"), path.join(mount, "Project/day1/A001.mov"));
  await ops.setIndexing(ref("Project"), "paused");
  await ops.setIndexing(ref("Project"), "on");
  await ops.indexingIdle();
  assert.equal(catalog.count(), 4);
  changes = 1;

  // ---------- Kept on disk, in the app's own folder ----------
  const onDisk = indexedFoldersFileSchema.parse(JSON.parse(await fs.readFile(indexFile, "utf8")));
  assert.equal(onDisk.folders.length, 1);
  assert.equal(onDisk.folders[0]?.folder.path, "Project");
  assert.ok(!JSON.stringify(onDisk).includes("scanning"), "what is running isn't saved");

  // ---------- A folder inside an indexed one is already covered ----------
  await assert.rejects(ops.setIndexing(ref("Project/day1"), "on"), (e: unknown) => {
    return e instanceof SourceError && e.code === "invalid" && e.message.includes("Project");
  });
  assert.equal(coveringIndex(onDisk.folders, ref("Project/day1"), true)?.folder.path, "Project");
  assert.equal(coveringIndex(onDisk.folders, ref("Projector"), true), null);
  assert.equal(coveringIndex(onDisk.folders, ref("Other"), true), null);

  // ---------- Pause, resume ----------
  const paused = await ops.setIndexing(ref("Project"), "paused");
  assert.equal(paused[0]?.state, "paused");
  assert.equal(paused[0]?.scan?.files, 4, "the last result is kept while paused");
  await ops.resumeIndexing();
  await ops.indexingIdle();
  assert.equal(changes, 1, "a paused folder isn't looked through");
  await write("Project/day2/C001.mov", "1");
  await ops.setIndexing(ref("Project"), "on");
  await ops.indexingIdle();
  assert.equal((await ops.listIndexedFolders())[0]?.scan?.files, 5);

  // ---------- A second copy of the app's services reads the same list ----------
  const again = makeOps();
  assert.equal((await again.listIndexedFolders())[0]?.folder.path, "Project");

  // ---------- Indexing the drive takes over the folders inside it ----------
  const whole = await ops.setIndexing(ref(""), "on");
  assert.deepEqual(
    whole.map((item) => [item.folder.path, item.name]),
    [["", "DRIVE-A"]],
  );
  await ops.indexingIdle();
  assert.equal((await ops.listIndexedFolders())[0]?.scan?.files, 6);
  assert.equal(catalog.count(), 6);
  assert.equal(catalog.searchNames("secret", 5).length, 0, "hidden folders stay out");

  // ---------- Stop: forgotten, and the files are as they were ----------
  assert.deepEqual(await ops.setIndexing(ref(""), "off"), []);
  assert.deepEqual(await ops.setIndexing(ref(""), "off"), [], "stopping twice is harmless");
  assert.equal(catalog.count(), 0, "stopping forgets the folder's rows");
  await fs.rm(path.join(mount, "Project/day2/C001.mov"));
  assert.deepEqual(await snapshot(), before);
} finally {
  await ops.indexingIdle();
  catalog.close();
  await fs.rm(root, { recursive: true, force: true });
}

console.log("indexing: ok");
