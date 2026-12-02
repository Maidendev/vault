import {
  SourceError,
  type EntryRef,
  type Notice,
  type RenamePlanRow,
  type RenameRule,
  type Volume,
} from "@maiden-vault/core";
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

  // ---------- Batch rename ----------
  const rule = (over: Partial<RenameRule> = {}): RenameRule => ({
    template: "{original}",
    case: "keep",
    spaces: "keep",
    counterStart: 1,
    find: null,
    replace: null,
    regex: false,
    onDisk: true,
    ...over,
  });
  const names = async (rel: string) => (await fs.readdir(path.join(mount, rel))).sort();
  await write("ren/A001_C001.mov", "one");
  await write("ren/A001_C002.mov", "two");
  await write("ren/Shot 3.mov", "three");
  await write("ren/take_1.mov", "taken");
  questions.length = 0;

  // A plan changes nothing; a name that is taken gets a suffix, and the plan says so.
  const plan = await ops.planRename(
    [ref("ren/A001_C001.mov"), ref("ren/A001_C002.mov")],
    rule({ template: "take_{counter}" }),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.from, r.to, r.status]),
    [
      ["A001_C001.mov", "take_1_2.mov", "clashResolved"],
      ["A001_C002.mov", "take_2.mov", "ok"],
    ],
  );
  assert.deepEqual(await names("ren"), [
    "A001_C001.mov",
    "A001_C002.mov",
    "Shot 3.mov",
    "take_1.mov",
  ]);

  // Applying it renames for real, keeps the contents, and writes the journal first.
  const lineCount = async () => (await fs.readFile(journalFile, "utf8")).trim().split("\n").length;
  const linesBefore = await lineCount();
  const renamed = await ops.applyRename(plan.rows);
  assert.equal(renamed.action, "rename");
  assert.equal(renamed.status, "done");
  assert.equal(renamed.ops.length, 2);
  assert.equal(await lineCount(), linesBefore + 2, "one line planned, one line done");
  assert.equal(await read("ren/take_1_2.mov"), "one");
  assert.equal(await read("ren/take_2.mov"), "two");
  assert.equal(await exists("ren/A001_C001.mov"), false);
  assert.equal(notices.at(-1)?.text, "Renamed 2 items");
  assert.equal(notices.at(-1)?.refresh, true);

  // The same plan again is stale: the files it names have gone.
  await assert.rejects(ops.applyRename(plan.rows), isError("notFound"));

  // Nothing is ever overwritten, and one bad row stops the whole batch before any change.
  const row = (
    from: string,
    to: string,
    status: RenamePlanRow["status"] = "ok",
  ): RenamePlanRow => ({ item: ref(`ren/${from}`), from, to, status, reason: null });
  await assert.rejects(ops.applyRename([row("Shot 3.mov", "take_2.mov")]), isError("invalid"));
  await assert.rejects(
    ops.applyRename([row("Shot 3.mov", "Shot three.mov"), row("take_1.mov", "take_2.mov")]),
    isError("invalid"),
  );
  assert.equal(await exists("ren/Shot three.mov"), false, "a later bad row stops the earlier one");
  assert.equal(await read("ren/take_2.mov"), "two");
  for (const bad of [
    "a/b.mov",
    "a\\b.mov",
    "bad:name.mov",
    "con.mov",
    "ends with dot.",
    "",
    "..",
  ]) {
    await assert.rejects(
      ops.applyRename([row("Shot 3.mov", bad)]),
      isError("invalid"),
      `"${bad}" is refused`,
    );
  }
  await assert.rejects(
    ops.applyRename([row("Shot 3.mov", "same.mov"), row("take_1.mov", "SAME.mov")]),
    isError("invalid"),
    "two items can't take one name",
  );
  assert.deepEqual(await names("ren"), ["Shot 3.mov", "take_1.mov", "take_1_2.mov", "take_2.mov"]);
  // Rows marked unchanged or invalid are skipped; a plan with nothing else has nothing to do.
  await assert.rejects(
    ops.applyRename([row("Shot 3.mov", "Shot 3.mov", "unchanged")]),
    isError("invalid"),
  );
  // A plan for a name that isn't what's on disk is out of date.
  await assert.rejects(
    ops.applyRename([{ ...row("Shot 3.mov", "x.mov"), from: "Something else.mov" }]),
    isError("invalid"),
  );

  // Undo puts names back, but leaves alone anything that has changed since.
  await write("ren/take_2.mov", "edited afterwards, so it is a different file now");
  questions.length = 0;
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
  assert.ok(questions[0]?.detail.includes("take_1_2.mov → A001_C001.mov"), questions[0]?.detail);
  assert.equal(await read("ren/A001_C001.mov"), "one");
  assert.equal(await exists("ren/take_2.mov"), true, "the edited file keeps its name");
  assert.equal(await exists("ren/A001_C002.mov"), false);
  assert.equal(notices.at(-1)?.tone, "error", "one item was left alone, and it says so");
  assert.deepEqual(await ops.undoLast(), { status: "nothing", count: 0 });

  // Folders rename too; a change of case on its own works.
  await write("ren/Day 1/x.txt", "x");
  const folderPlan = await ops.planRename(
    [ref("ren/Day 1")],
    rule({ find: "Day ", replace: "Day_" }),
  );
  assert.equal(folderPlan.rows[0]?.to, "Day_1");
  await ops.applyRename(folderPlan.rows);
  assert.equal(await read("ren/Day_1/x.txt"), "x");
  const upper = await ops.planRename([ref("ren/Shot 3.mov")], rule({ case: "upper" }));
  assert.equal(upper.rows[0]?.to, "SHOT 3.mov");
  await ops.applyRename(upper.rows);
  assert.ok((await names("ren")).includes("SHOT 3.mov"), "the new case is what's on disk");
  assert.ok(!(await names("ren")).includes("Shot 3.mov"));

  // Items from different folders are planned folder by folder, in the order they were given.
  const mixed = await ops.planRename(
    [ref("ren/take_1.mov"), ref("misc/notes.txt"), ref("ren/A001_C001.mov")],
    rule({ template: "{original}_v2" }),
  );
  assert.deepEqual(
    mixed.rows.map((r) => r.to),
    ["take_1_v2.mov", "notes_v2.txt", "A001_C001_v2.mov"],
  );
  assert.equal(
    (await ops.planRename([ref("ren/take_1.mov"), ref("ren/take_1.mov")], rule())).rows.length,
    1,
    "an item listed twice is planned once",
  );

  // A drive can't be renamed, a missing item is a row that says so, and a read-only drive refuses.
  await assert.rejects(ops.planRename([ref("")], rule()), isError("invalid"));
  const missing = await ops.planRename([ref("ren/gone.mov")], rule({ case: "upper" }));
  assert.equal(missing.rows[0]?.status, "invalid");
  readOnly = true;
  await assert.rejects(ops.planRename([ref("ren/take_1.mov")], rule()), isError("denied"));
  await assert.rejects(ops.applyRename([row("take_1.mov", "take_one.mov")]), isError("denied"));
  readOnly = false;
  assert.equal(await exists("ren/take_1.mov"), true);

  // Undo the last two renames (the case change, then the folder): original names return.
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
  assert.ok((await names("ren")).includes("Shot 3.mov"));
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
  assert.ok((await names("ren")).includes("Day 1"));
  assert.deepEqual(await ops.undoLast(), { status: "nothing", count: 0 });
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
