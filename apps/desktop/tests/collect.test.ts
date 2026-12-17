import { SourceError, type EntryRef, type Notice, type Volume } from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createFileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// Collect: items from several folders into one new folder, on another "drive" (folders in
// the OS temp directory). The dialogs and the trash are replaced; the files, the journal
// and the copy engine are real.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-collect-test-"));
const mounts = { a: path.join(root, "driveA"), b: path.join(root, "driveB") };
const trashDir = path.join(root, "trash");
await fs.mkdir(mounts.a);
await fs.mkdir(mounts.b);
await fs.mkdir(trashDir);

let bReadOnly = false;
const volume = (id: "a" | "b"): Volume => ({
  id,
  name: `DRIVE-${id.toUpperCase()}`,
  mountPath: mounts[id],
  kind: "external",
  totalBytes: null,
  freeBytes: null,
  readOnly: id === "b" && bReadOnly,
  ejectable: false,
});
const ref = (vol: "a" | "b", p: string): EntryRef => ({
  sourceId: "local",
  volumeId: vol,
  path: p,
});
const abs = (vol: "a" | "b", rel: string) => path.join(mounts[vol], rel);
const write = async (vol: "a" | "b", rel: string, text: string) => {
  await fs.mkdir(path.dirname(abs(vol, rel)), { recursive: true });
  await fs.writeFile(abs(vol, rel), text);
};
const read = (vol: "a" | "b", rel: string) => fs.readFile(abs(vol, rel), "utf8");
const exists = (vol: "a" | "b", rel: string) =>
  fs.lstat(abs(vol, rel)).then(
    () => true,
    () => false,
  );
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

let answer = true;
let sameDrive = false;
const questions: { message: string; detail: string; accept: string }[] = [];
const notices: Notice[] = [];
const journal = new Journal(path.join(root, "userData", "journal.jsonl"));

const ops = createFileOps({
  platform: process.platform,
  volumes: {
    list: async () => [volume("a"), volume("b")],
    find: (id) => (id === "a" || id === "b" ? volume(id) : null),
  },
  journal,
  confirm: async (q) => {
    questions.push(q);
    return answer;
  },
  trash: async (p) => {
    await fs.rename(p, path.join(trashDir, `${Date.now()}-${Math.random()}-${path.basename(p)}`));
  },
  openDefault: async () => "",
  chooseMacApp: async () => null,
  notify: (n) => notices.push(n),
  sameDrive: async () => sameDrive,
});

try {
  // Search results come from several folders, and two of them share a name.
  await write("a", "day1/truck.mov", "DAY1 TRUCK");
  await write("a", "day2/truck.mov", "DAY2 TRUCK");
  await write("a", "day2/pier.mov", "PIER");
  await fs.mkdir(abs("b", "Selects"));
  const found = [ref("a", "day1/truck.mov"), ref("a", "day2/truck.mov"), ref("a", "day2/pier.mov")];

  // ---------- Saying no changes nothing: not even the folder is made ----------
  answer = false;
  const declined = await ops.collect(found, ref("b", "Selects"), "red truck", "copy");
  assert.deepEqual(declined, { status: "cancelled", count: 0, folder: null });
  assert.equal(await exists("b", "Selects/red truck"), false);
  assert.equal((await journal.entries()).length, 0, "nothing is journaled for a declined plan");
  assert.ok(
    questions[0]?.message.includes("Copy 3 items into a new folder “red truck”"),
    questions[0]?.message,
  );
  assert.ok(questions[0]?.detail.includes("A new folder “red truck” will be made in “Selects”"));
  assert.ok(questions[0]?.detail.includes("truck.mov → saved as truck_2.mov"));
  answer = true;

  // ---------- Copy into a new folder on another drive ----------
  const collected = await ops.collect(found, ref("b", "Selects"), "  red truck ", "copy");
  assert.deepEqual(collected, {
    status: "done",
    count: 3,
    folder: ref("b", "Selects/red truck"),
  });
  assert.equal(await read("b", "Selects/red truck/truck.mov"), "DAY1 TRUCK");
  assert.equal(await read("b", "Selects/red truck/truck_2.mov"), "DAY2 TRUCK");
  assert.equal(await read("b", "Selects/red truck/pier.mov"), "PIER");
  assert.equal(await read("a", "day1/truck.mov"), "DAY1 TRUCK", "a copy leaves the originals");
  const entries = await journal.entries();
  assert.deepEqual(
    entries.map((e) => [e.action, e.status]),
    [
      ["create", "done"],
      ["copy", "done"],
    ],
    "the folder is journaled before the copy",
  );
  assert.deepEqual(entries[0]?.ops, [
    { from: null, to: ref("b", "Selects/red truck"), fingerprint: "dir" },
  ]);

  // ---------- A taken name is never merged into: the new folder gets _2 ----------
  const again = await ops.collect([found[2] as EntryRef], ref("b", "Selects"), "Red Truck", "copy");
  assert.deepEqual(again.folder, ref("b", "Selects/Red Truck_2"));
  assert.equal(await read("b", "Selects/Red Truck_2/pier.mov"), "PIER");
  assert.deepEqual(await fs.readdir(abs("b", "Selects/red truck")), [
    "pier.mov",
    "truck.mov",
    "truck_2.mov",
  ]);

  // ---------- Undo: the copies first, then the folder, and only while it is empty ----------
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 }); // the copy into _2
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 }); // the empty folder _2
  assert.equal(await exists("b", "Selects/Red Truck_2"), false);
  assert.ok(questions.at(-1)?.message.includes("Undo the last new folder"));

  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 3 }); // the first copy
  // Something a person put in the folder since: the folder is theirs now and stays.
  await write("b", "Selects/red truck/notes.txt", "mine");
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 0 });
  assert.equal(await read("b", "Selects/red truck/notes.txt"), "mine");
  assert.ok(questions.at(-1)?.detail.includes("has things in it now"));
  assert.equal(await exists("a", "day2/pier.mov"), true);

  // ---------- Move on the same drive: renamed into the new folder, and put back by Undo ----------
  sameDrive = true;
  const moved = await ops.collect(
    [ref("a", "day1/truck.mov"), ref("a", "day2/pier.mov")],
    ref("a", ""),
    "Scene 14",
    "move",
  );
  assert.deepEqual(moved, { status: "done", count: 2, folder: ref("a", "Scene 14") });
  assert.equal(await read("a", "Scene 14/truck.mov"), "DAY1 TRUCK");
  assert.equal(await exists("a", "day1/truck.mov"), false);
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 2 });
  assert.equal(await read("a", "day1/truck.mov"), "DAY1 TRUCK");
  assert.equal(await read("a", "day2/pier.mov"), "PIER");
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
  assert.equal(await exists("a", "Scene 14"), false);
  sameDrive = false;

  // ---------- Refusals change nothing ----------
  const before = (await journal.entries()).length;
  for (const bad of ["", "   ", "a/b", "..", "CON", "what?", "trailing.", "x".repeat(300)]) {
    await assert.rejects(ops.collect(found, ref("b", "Selects"), bad, "copy"), isError("invalid"));
  }
  // Into a file, not a folder.
  await assert.rejects(
    ops.collect(found, ref("a", "day2/pier.mov"), "x", "copy"),
    isError("invalid"),
  );
  // A folder can't be collected into a new folder inside itself.
  await assert.rejects(
    ops.collect([ref("a", "day2")], ref("a", "day2"), "inside", "copy"),
    isError("invalid"),
  );
  assert.equal(await exists("a", "day2/inside"), false);
  bReadOnly = true;
  await assert.rejects(ops.collect(found, ref("b", "Selects"), "ro", "copy"), isError("denied"));
  bReadOnly = false;
  assert.equal(await exists("b", "Selects/ro"), false);
  assert.equal((await journal.entries()).length, before, "a refused collect journals nothing");
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
