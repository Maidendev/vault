import { SourceError, type EntryRef, type Notice, type Volume } from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { archiveCommand } from "../src/main/ops/compress";
import { createFileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// Real folders in the OS temp directory stand in for a drive. The dialogs and
// the trash are replaced; the files, the journal and the zip tool are real.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-ops-test-"));
const mount = path.join(root, "drive");
const trashDir = path.join(root, "trash");
const journalFile = path.join(root, "userData", "journal.jsonl");
await fs.mkdir(mount);
await fs.mkdir(trashDir);

const volume = (readOnly: boolean): Volume => ({
  id: "t",
  name: "TEST",
  mountPath: mount,
  kind: "internal",
  totalBytes: null,
  freeBytes: null,
  readOnly,
  ejectable: false,
});
let readOnly = false;
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "t", path: p });
const write = async (rel: string, text: string) => {
  const file = path.join(mount, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
};
const exists = (rel: string) =>
  fs.lstat(path.join(mount, rel)).then(
    () => true,
    () => false,
  );
const read = (rel: string) => fs.readFile(path.join(mount, rel), "utf8");
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

let answer = true;
const questions: { message: string; detail: string; accept: string }[] = [];
const notices: Notice[] = [];
const opened: string[] = [];
const started: { file: string; args: string[] }[] = [];
const journal = new Journal(journalFile);

const ops = createFileOps({
  platform: process.platform,
  volumes: {
    list: async () => [volume(readOnly)],
    find: (id) => (id === "t" ? volume(readOnly) : null),
  },
  journal,
  confirm: async (q) => {
    questions.push(q);
    return answer;
  },
  trash: async (abs) => {
    await fs.rename(
      abs,
      path.join(trashDir, `${Date.now()}-${Math.random()}-${path.basename(abs)}`),
    );
  },
  openDefault: async (abs) => {
    opened.push(abs);
    return "";
  },
  chooseMacApp: async () => null,
  notify: (n) => notices.push(n),
  listApps: async () => [
    {
      path: process.platform === "win32" ? "C:\\Apps\\vlc.exe" : "/Applications/VLC.app",
      name: "VLC",
    },
  ],
  launch: async (c) => {
    started.push(c);
  },
});

try {
  // ---------- Copy in ----------
  await write("src/clip.mov", "NEW CLIP");
  await write("src/Day/sub/a.txt", "AAA");
  await write("src/Day/b.txt", "BBB");
  await write("dest/clip.mov", "ORIGINAL");

  const copied = await ops.copyIn(ref("dest"), [
    path.join(mount, "src", "clip.mov"),
    path.join(mount, "src", "Day"),
  ]);
  assert.deepEqual(copied, { status: "copied", count: 2 });
  assert.equal(await read("dest/clip.mov"), "ORIGINAL", "an existing file is never replaced");
  assert.equal(await read("dest/clip_2.mov"), "NEW CLIP", "a taken name gets _2");
  assert.equal(await read("dest/Day/sub/a.txt"), "AAA");
  assert.equal(await read("dest/Day/b.txt"), "BBB");
  assert.ok(questions[0]?.message.includes("Copy 2 items into “dest”"), questions[0]?.message);
  assert.ok(questions[0]?.detail.includes("clip.mov → saved as clip_2.mov"), questions[0]?.detail);
  assert.equal(notices.at(-1)?.tone, "done");
  assert.equal(notices.at(-1)?.refresh, true);

  // The journal got a "planned" line before the work and a "done" line after.
  const lines = (await fs.readFile(journalFile, "utf8"))
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { status: string; action: string });
  assert.deepEqual(
    lines.map((l) => l.status),
    ["planned", "done"],
  );
  assert.equal(lines[0]?.action, "copy");

  // Saying no changes nothing and writes nothing.
  answer = false;
  const before = (await fs.readFile(journalFile, "utf8")).length;
  assert.deepEqual(await ops.copyIn(ref("dest"), [path.join(mount, "src", "clip.mov")]), {
    status: "cancelled",
    count: 0,
  });
  assert.equal(await exists("dest/clip_3.mov"), false);
  assert.equal((await fs.readFile(journalFile, "utf8")).length, before);
  answer = true;

  // A folder can't go inside itself; a read-only drive and a non-folder are refused.
  await assert.rejects(
    ops.copyIn(ref("dest/Day/sub"), [path.join(mount, "dest", "Day")]),
    isError("invalid"),
  );
  // Same refusal when the folder is reached through an alias (a link to its parent).
  const alias = path.join(root, "alias");
  await fs.symlink(
    path.join(mount, "dest"),
    alias,
    process.platform === "win32" ? "junction" : "dir",
  );
  await assert.rejects(
    ops.copyIn(ref("dest/Day/sub"), [path.join(alias, "Day")]),
    isError("invalid"),
  );
  await assert.rejects(
    ops.copyIn(ref("dest/clip.mov"), [path.join(mount, "src", "clip.mov")]),
    isError("invalid"),
  );
  readOnly = true;
  await assert.rejects(
    ops.copyIn(ref("dest"), [path.join(mount, "src", "clip.mov")]),
    isError("denied"),
  );
  readOnly = false;
  await assert.rejects(ops.copyIn(ref("dest"), ["relative/path"]), isError("invalid"));

  // ---------- Zip ----------
  const zipCmd = archiveCommand(process.platform, "x.zip", mount, ["a"]);
  const haveZipTool = await fs.access(zipCmd.file).then(
    () => true,
    () => false,
  );
  if (haveZipTool) {
    await write("media/Flatliners – 1990.mp4", "VIDEO BYTES ".repeat(1000));
    const z1 = await ops.compress([ref("media/Flatliners – 1990.mp4")]);
    assert.equal(z1.path, "media/Flatliners – 1990.zip");
    const head = (await fs.readFile(path.join(mount, z1.path))).subarray(0, 2).toString();
    assert.equal(head, "PK", "a real zip");
    assert.equal(
      await read("media/Flatliners – 1990.mp4"),
      "VIDEO BYTES ".repeat(1000),
      "the original is untouched",
    );
    assert.equal(
      (await fs.readdir(path.join(mount, "media"))).some((n) => n.startsWith(".vault-")),
      false,
      "no temporary file left",
    );

    // Zipping again doesn't overwrite: the name gets _2. A folder gets its own name.
    const z2 = await ops.compress([ref("media/Flatliners – 1990.mp4")]);
    assert.equal(z2.path, "media/Flatliners – 1990_2.zip");
    const z3 = await ops.compress([ref("dest/Day")]);
    assert.equal(z3.path, "dest/Day.zip");
    // Items from different folders are refused.
    await assert.rejects(
      ops.compress([ref("media/Flatliners – 1990.mp4"), ref("dest/clip.mov")]),
      isError("invalid"),
    );

    // ---------- Undo, newest first, through the trash ----------
    const undone1 = await ops.undoLast();
    assert.deepEqual(undone1, { status: "undone", count: 1 });
    assert.equal(await exists("dest/Day.zip"), false, "the newest zip went to the trash");
    assert.equal(await exists("media/Flatliners – 1990_2.zip"), true);
    assert.equal((await fs.readdir(trashDir)).length >= 1, true);
    assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
    assert.equal(await exists("media/Flatliners – 1990_2.zip"), false);
    // Next in line is the copy from earlier: changing a copied file first means it is left alone.
    await fs.appendFile(path.join(mount, "dest", "clip_2.mov"), " EDITED");
    const undone3 = await ops.undoLast(); // the earlier zip
    assert.deepEqual(undone3, { status: "undone", count: 1 });
    const undone4 = await ops.undoLast(); // the copy: Day folder moves, edited clip_2.mov stays
    assert.equal(undone4.status, "undone");
    assert.equal(undone4.count, 1);
    assert.equal(await exists("dest/Day"), false);
    assert.equal(await exists("dest/clip_2.mov"), true, "a changed file is not touched");
    assert.equal(notices.at(-1)?.tone, "error");
    assert.deepEqual(await ops.undoLast(), { status: "nothing", count: 0 });
    // The originals were never touched by any of it.
    assert.equal(await read("dest/clip.mov"), "ORIGINAL");
    assert.equal(await read("media/Flatliners – 1990.mp4"), "VIDEO BYTES ".repeat(1000));
  }

  // ---------- Open and Open with ----------
  await write("misc/setup.exe", "MZ");
  await write("misc/notes.txt", "hi");
  await assert.rejects(ops.open(ref("misc/setup.exe")), isError("denied"));
  await assert.rejects(ops.openWithList(ref("misc/setup.exe")), isError("denied"));
  await assert.rejects(ops.open(ref("misc")), isError("invalid"), "folders aren't opened this way");
  await ops.open(ref("misc/notes.txt"));
  assert.equal(opened.length, 1);
  assert.ok(opened[0]?.endsWith("notes.txt"));
  assert.deepEqual(
    (await ops.openWithList(ref("misc/notes.txt"))).map((a) => a.name),
    ["VLC"],
  );
  const listed = (await ops.openWithList(ref("misc/notes.txt")))[0];
  assert.ok(listed);
  await ops.openWith(ref("misc/notes.txt"), listed.id);
  assert.equal(started.length, 1);
  assert.ok(started[0]?.args.some((a) => a.endsWith("notes.txt")));
  // An app the page made up is never started.
  await assert.rejects(
    ops.openWith(ref("misc/notes.txt"), "C:\\Windows\\System32\\cmd.exe"),
    isError("invalid"),
  );
  assert.equal(started.length, 1);
  // Not a local item, or a path that climbs out of the drive.
  await assert.rejects(
    ops.open({ sourceId: "cloud", volumeId: "t", path: "a.txt" }),
    isError("invalid"),
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
