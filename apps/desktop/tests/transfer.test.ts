import {
  SourceError,
  type EntryRef,
  type Notice,
  type TransferProgress,
  type Volume,
} from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createFileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// Copy, move and delete between two "drives" (folders in the OS temp directory). The
// dialogs and the trash are replaced; the files, the journal and the copy engine are real.
// A test machine has one disk, so whether a move stays on one drive is switched by hand.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-transfer-test-"));
const mounts = { a: path.join(root, "driveA"), b: path.join(root, "driveB") };
const trashDir = path.join(root, "trash");
await fs.mkdir(mounts.a);
await fs.mkdir(mounts.b);
await fs.mkdir(trashDir);

const readOnly = { a: false, b: false };
const volume = (id: "a" | "b"): Volume => ({
  id,
  name: `DRIVE-${id.toUpperCase()}`,
  mountPath: mounts[id],
  kind: "external",
  totalBytes: null,
  freeBytes: null,
  readOnly: readOnly[id],
  ejectable: false,
});
const ref = (vol: "a" | "b", p: string): EntryRef => ({
  sourceId: "local",
  volumeId: vol,
  path: p,
});
const abs = (vol: "a" | "b", rel: string) => path.join(mounts[vol], rel);
const write = async (vol: "a" | "b", rel: string, text: string | Buffer) => {
  await fs.mkdir(path.dirname(abs(vol, rel)), { recursive: true });
  await fs.writeFile(abs(vol, rel), text);
};
const read = (vol: "a" | "b", rel: string) => fs.readFile(abs(vol, rel), "utf8");
const exists = (vol: "a" | "b", rel: string) =>
  fs.lstat(abs(vol, rel)).then(
    () => true,
    () => false,
  );
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

let answer = true;
let sameDrive = false;
let trashFails: string | null = null;
let onConfirm: (() => void) | null = null;
const questions: { message: string; detail: string; accept: string; danger?: boolean }[] = [];
const notices: Notice[] = [];
const progress: TransferProgress[] = [];
const trashed: string[] = [];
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
    onConfirm?.();
    return answer;
  },
  trash: async (p) => {
    if (trashFails !== null && p.includes(trashFails)) throw new Error("no recycle bin here");
    trashed.push(p);
    await fs.rename(p, path.join(trashDir, `${Date.now()}-${Math.random()}-${path.basename(p)}`));
  },
  openDefault: async () => "",
  chooseMacApp: async () => null,
  notify: (n) => notices.push(n),
  progress: (p) => progress.push(p),
  sameDrive: async () => sameDrive,
});
const lastProgress = () => progress[progress.length - 1];

try {
  // ---------- Copy to another drive ----------
  await write("a", "src/clip.mov", "NEW CLIP");
  await write("a", "src/Day/sub/a.txt", "AAA");
  await write("a", "src/Day/b.txt", "BBB");
  await write("b", "dest/clip.mov", "ORIGINAL");

  const copied = await ops.transfer(
    [ref("a", "src/clip.mov"), ref("a", "src/Day")],
    ref("b", "dest"),
    "copy",
  );
  assert.deepEqual(copied, { status: "done", count: 2 });
  assert.equal(await read("b", "dest/clip.mov"), "ORIGINAL", "an existing file is never replaced");
  assert.equal(await read("b", "dest/clip_2.mov"), "NEW CLIP", "a taken name gets _2");
  assert.equal(await read("b", "dest/Day/sub/a.txt"), "AAA");
  assert.equal(await read("b", "dest/Day/b.txt"), "BBB");
  assert.equal(await read("a", "src/clip.mov"), "NEW CLIP", "a copy leaves the original");
  assert.ok(questions[0]?.message.includes("Copy 2 items into “dest”"), questions[0]?.message);
  assert.ok(questions[0]?.detail.includes("clip.mov → saved as clip_2.mov"));
  const end = lastProgress();
  assert.equal(end?.phase, "done");
  assert.equal(end?.kind, "copy");
  assert.equal(end?.itemsTotal, 3, "files are counted the way Explorer counts them");
  assert.equal(end?.itemsDone, 3);
  assert.ok(
    progress.some((p) => p.phase === "running"),
    "progress is reported while it runs",
  );
  assert.ok(end?.message.includes("Copied 2 items into “dest”"), end?.message);
  const journalAfterCopy = await journal.entries();
  assert.equal(journalAfterCopy.at(-1)?.action, "copy");
  assert.equal(journalAfterCopy.at(-1)?.status, "done");

  // Undo takes the copies to the trash and leaves the originals and what was already there.
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 2 });
  assert.equal(await exists("b", "dest/clip_2.mov"), false);
  assert.equal(await exists("b", "dest/Day"), false);
  assert.equal(await read("b", "dest/clip.mov"), "ORIGINAL");
  assert.equal(await exists("a", "src/Day/b.txt"), true);

  // ---------- Refusals change nothing ----------
  await assert.rejects(
    ops.transfer([ref("a", "src")], ref("a", "src/Day/sub"), "copy"),
    isError("invalid"),
  );
  await assert.rejects(ops.transfer([ref("a", "")], ref("b", "dest"), "copy"), isError("invalid"));
  readOnly.b = true;
  await assert.rejects(
    ops.transfer([ref("a", "src/clip.mov")], ref("b", "dest"), "copy"),
    isError("denied"),
  );
  readOnly.b = false;
  readOnly.a = true;
  await assert.rejects(
    ops.transfer([ref("a", "src/clip.mov")], ref("b", "dest"), "move"),
    isError("denied"),
  );
  await assert.rejects(ops.trashItems([ref("a", "src/clip.mov")]), isError("denied"));
  readOnly.a = false;
  await assert.rejects(
    ops.transfer([ref("a", "src/clip.mov")], ref("a", "src"), "move"),
    isError("invalid"),
    "moving something to the folder it is already in does nothing",
  );
  assert.equal(await read("a", "src/clip.mov"), "NEW CLIP");

  // Declining the dialog changes nothing, and the card is told it was cancelled with no message.
  answer = false;
  progress.length = 0;
  assert.deepEqual(await ops.transfer([ref("a", "src/clip.mov")], ref("b", "dest"), "copy"), {
    status: "cancelled",
    count: 0,
  });
  assert.equal(await exists("b", "dest/clip_2.mov"), false);
  assert.deepEqual([lastProgress()?.phase, lastProgress()?.message], ["cancelled", ""]);
  answer = true;

  // ---------- Move to another drive: copy, check, then the original goes to the trash ----------
  sameDrive = false;
  trashed.length = 0;
  const moved = await ops.transfer(
    [ref("a", "src/Day"), ref("a", "src/clip.mov")],
    ref("b", "dest"),
    "move",
  );
  assert.deepEqual(moved, { status: "done", count: 2 });
  assert.equal(await read("b", "dest/Day/sub/a.txt"), "AAA");
  assert.equal(await read("b", "dest/clip_2.mov"), "NEW CLIP");
  assert.equal(await exists("a", "src/Day"), false, "the original is gone from its drive");
  assert.equal(await exists("a", "src/clip.mov"), false);
  assert.equal(trashed.length, 2, "…because it went to the trash, not into thin air");
  assert.ok(questions.at(-1)?.detail.includes("only then moves the original"));
  assert.equal((await journal.entries()).at(-1)?.action, "move");

  // Undo can't bring that back by itself; it says so and the next Undo reaches the change before.
  const noUndo = await ops.undoLast();
  assert.deepEqual(noUndo, { status: "nothing", count: 0 });
  assert.ok(notices.at(-1)?.text.includes("originals are in the"), notices.at(-1)?.text);
  assert.equal(await exists("b", "dest/Day"), true, "nothing was touched");

  // ---------- Move on one drive is a rename, and can be undone ----------
  sameDrive = true;
  await write("b", "work/take1.mov", "T1");
  await write("b", "work/Reel/x.txt", "XX");
  await fs.mkdir(abs("b", "archive"));
  progress.length = 0;
  const same = await ops.transfer(
    [ref("b", "work/take1.mov"), ref("b", "work/Reel")],
    ref("b", "archive"),
    "move",
  );
  assert.deepEqual(same, { status: "done", count: 2 });
  assert.equal(await read("b", "archive/take1.mov"), "T1");
  assert.equal(await read("b", "archive/Reel/x.txt"), "XX");
  assert.equal(await exists("b", "work/take1.mov"), false);
  assert.ok(questions.at(-1)?.detail.includes("moved in place, instantly"));
  assert.equal(lastProgress()?.itemsDone, 2);
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 2 });
  assert.equal(await read("b", "work/take1.mov"), "T1");
  assert.equal(await read("b", "work/Reel/x.txt"), "XX");
  assert.equal(await exists("b", "archive/Reel"), false);

  // ---------- A move whose original can't be trashed keeps both and says so ----------
  sameDrive = false;
  await write("a", "stuck/keep.mov", "KEEP");
  trashFails = "keep.mov";
  const stuck = await ops.transfer([ref("a", "stuck/keep.mov")], ref("b", "archive"), "move");
  trashFails = null;
  assert.deepEqual(stuck, { status: "done", count: 1 });
  assert.equal(await read("a", "stuck/keep.mov"), "KEEP", "the original stays");
  assert.equal(await read("b", "archive/keep.mov"), "KEEP", "the copy is there");
  assert.equal(notices.at(-1)?.tone, "error");
  assert.ok(notices.at(-1)?.text.includes("couldn't be moved to the"), notices.at(-1)?.text);
  assert.equal(
    (await journal.entries()).at(-1)?.action,
    "copy",
    "recorded as a copy, so it can be undone",
  );
  assert.deepEqual(await ops.undoLast(), { status: "undone", count: 1 });
  assert.equal(await exists("b", "archive/keep.mov"), false);

  // ---------- Pause, resume and cancel ----------
  const big = Buffer.alloc(24 * 1024 * 1024, 7);
  await write("a", "big/huge.mov", big);
  onConfirm = () => {
    const id = lastProgress()?.id;
    assert.ok(id, "progress has started before the dialog is shown");
    ops.controlTransfer(id, "pause");
  };

  progress.length = 0;
  const pausedRun = ops.transfer([ref("a", "big/huge.mov")], ref("b", "archive"), "copy");
  await sleep(700);
  assert.equal(lastProgress()?.phase, "paused");
  assert.equal(lastProgress()?.bytesDone, 0, "nothing is written while paused");
  assert.equal(
    await ops.transfer([ref("a", "big/huge.mov")], ref("b", "archive"), "copy").then(
      () => "ran",
      (e: unknown) => (e instanceof SourceError ? e.code : "?"),
    ),
    "invalid",
    "only one transfer at a time",
  );
  ops.controlTransfer(lastProgress()?.id ?? "", "resume");
  assert.deepEqual(await pausedRun, { status: "done", count: 1 });
  assert.equal((await fs.stat(abs("b", "archive/huge.mov"))).size, big.length);
  assert.equal(lastProgress()?.phase, "done");

  progress.length = 0;
  const cancelledRun = ops.transfer([ref("a", "big/huge.mov")], ref("b", "archive"), "copy");
  await sleep(700);
  assert.equal(lastProgress()?.phase, "paused");
  ops.controlTransfer(lastProgress()?.id ?? "", "cancel");
  const cancelled = await cancelledRun;
  onConfirm = null;
  assert.deepEqual(cancelled, { status: "cancelled", count: 0 });
  assert.equal(
    await exists("b", "archive/huge_2.mov"),
    false,
    "a cancelled copy leaves no part-file",
  );
  assert.equal(
    (await fs.stat(abs("a", "big/huge.mov"))).size,
    big.length,
    "the original is untouched",
  );
  assert.equal(lastProgress()?.phase, "cancelled");
  assert.ok(lastProgress()?.message.startsWith("Cancelled."), lastProgress()?.message);

  // ---------- Delete goes to the trash, after a dialog that defaults to Cancel ----------
  await write("a", "junk/one.txt", "1");
  await write("a", "junk/Folder/two.txt", "2");
  trashed.length = 0;
  answer = false;
  assert.deepEqual(await ops.trashItems([ref("a", "junk/one.txt")]), {
    status: "cancelled",
    count: 0,
  });
  assert.equal(await exists("a", "junk/one.txt"), true, "declining deletes nothing");
  answer = true;
  const deleted = await ops.trashItems([
    ref("a", "junk/one.txt"),
    ref("a", "junk/Folder"),
    ref("a", "junk/Folder/two.txt"), // inside a selected folder: goes with it
    ref("a", "junk/gone.txt"), // not there any more: ignored
  ]);
  assert.deepEqual(deleted, { status: "trashed", count: 2 });
  assert.equal(trashed.length, 2, "the nested item isn't trashed twice");
  assert.equal(await exists("a", "junk/one.txt"), false);
  assert.equal(await exists("a", "junk/Folder"), false);
  const askDelete = questions.at(-1);
  assert.equal(askDelete?.danger, true);
  assert.equal(askDelete?.accept, "Delete");
  assert.ok(askDelete?.message.startsWith("Delete 2 items"), askDelete?.message);
  assert.equal(lastProgress()?.kind, "trash");
  assert.equal((await journal.entries()).at(-1)?.action, "trash");
  await assert.rejects(ops.trashItems([ref("a", "")]), isError("invalid"));
  await assert.rejects(ops.trashItems([ref("a", "junk/never.txt")]), isError("notFound"));

  // A drive that can't take it into a trash refuses, and the item stays.
  await write("a", "junk/net.txt", "N");
  trashFails = "net.txt";
  const refused = await ops.trashItems([ref("a", "junk/net.txt")]);
  trashFails = null;
  assert.deepEqual(refused, { status: "trashed", count: 0 });
  assert.equal(await exists("a", "junk/net.txt"), true);
  assert.equal(notices.at(-1)?.tone, "error");

  // Undo after a delete explains where the items are, then reaches the change before it.
  assert.deepEqual(await ops.undoLast(), { status: "nothing", count: 0 });
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
