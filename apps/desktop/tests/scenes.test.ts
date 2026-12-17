import {
  DEFAULT_SCENE_FOLDER_TEMPLATE,
  SourceError,
  scriptAttachmentsFileSchema,
  type EntryRef,
  type Notice,
  type Volume,
} from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createFileOps } from "../src/main/ops";
import { Journal } from "../src/main/ops/journal";

// A script attached to a folder: scene folders made from it, then shots sorted into them.
// The dialogs and the trash are replaced; the files, the journal and the script reader are real.

const root = await fs.mkdtemp(path.join(os.tmpdir(), "vault-scenes-test-"));
const mount = path.join(root, "drive");
const trashDir = path.join(root, "trash");
const scriptsFile = path.join(root, "userData", "scripts.json");
await fs.mkdir(mount);
await fs.mkdir(trashDir);

let readOnly = false;
const volume = (): Volume => ({
  id: "a",
  name: "DRIVE-A",
  mountPath: mount,
  kind: "external",
  totalBytes: null,
  freeBytes: null,
  readOnly,
  ejectable: false,
});
const ref = (p: string): EntryRef => ({ sourceId: "local", volumeId: "a", path: p });
const abs = (rel: string) => path.join(mount, rel);
const write = async (rel: string, text: string) => {
  await fs.mkdir(path.dirname(abs(rel)), { recursive: true });
  await fs.writeFile(abs(rel), text);
};
const exists = (rel: string) =>
  fs.lstat(abs(rel)).then(
    () => true,
    () => false,
  );
const isError = (code: string) => (e: unknown) => e instanceof SourceError && e.code === code;

const questions: { message: string; detail: string }[] = [];
const notices: Notice[] = [];
const journal = new Journal(path.join(root, "userData", "journal.jsonl"));

const ops = createFileOps({
  platform: process.platform,
  volumes: { list: async () => [volume()], find: (id) => (id === "a" ? volume() : null) },
  journal,
  confirm: async (q) => {
    questions.push(q);
    return true;
  },
  trash: async (p) => {
    await fs.rename(p, path.join(trashDir, `${Date.now()}-${Math.random()}-${path.basename(p)}`));
  },
  openDefault: async () => "",
  chooseMacApp: async () => null,
  notify: (n) => notices.push(n),
  scriptsFile,
});

const SCRIPT = `Title: Harbor Lights

INT. OFFICE - DAY #1#

Mara reads the ledger.

EXT. PIER - NIGHT #2#

The boats knock together.

INT./EXT. TRUCK - DAWN #3#

They drive.
`;

try {
  await write("Harbor/harbor.fountain", SCRIPT);
  const script = ref("Harbor/harbor.fountain");
  const parent = ref("Harbor");
  const template = DEFAULT_SCENE_FOLDER_TEMPLATE;

  // ---------- Only a script is read ----------
  await write("Harbor/notes.txt", "not a script");
  await assert.rejects(
    ops.planSceneFolders(ref("Harbor/notes.txt"), parent, template),
    isError("invalid"),
  );
  await assert.rejects(ops.planSceneFolders(script, parent, "{nope}"), isError("invalid"));
  await fs.rm(abs("Harbor/notes.txt"));

  // ---------- The plan reads; it makes nothing ----------
  const first = await ops.planSceneFolders(script, parent, template);
  assert.equal(first.title, "Harbor Lights");
  assert.equal(first.sceneCount, 3);
  assert.deepEqual(
    first.plan.rows.map((row) => row.status),
    ["create", "create", "create"],
  );
  const names = first.plan.rows.map((row) => row.name);
  assert.equal(new Set(names).size, 3);
  assert.ok(names[0]?.startsWith("001 "), `scene 1's folder starts with its number: ${names[0]}`);
  assert.deepEqual(await fs.readdir(abs("Harbor")), ["harbor.fountain"]);
  assert.equal((await journal.entries()).length, 0);
  assert.deepEqual(await ops.listScriptAttachments(), []);
  // Sorting needs an attached script.
  await assert.rejects(ops.planSceneSort(parent, null), isError("invalid"));

  // ---------- A plan the person didn't see is refused ----------
  const forged = {
    parent,
    rows: first.plan.rows.map((row, i) => (i === 0 ? { ...row, name: "Somewhere Else" } : row)),
  };
  await assert.rejects(ops.applySceneFolders(script, template, forged), isError("invalid"));
  // The folder changed after the list was made: scene 2's folder appeared.
  await fs.mkdir(abs(`Harbor/${names[1]}`));
  await assert.rejects(ops.applySceneFolders(script, template, first.plan), isError("invalid"));
  assert.equal(await exists(`Harbor/${names[0]}`), false);
  assert.equal((await journal.entries()).length, 0, "nothing is journaled for a refused plan");

  // ---------- A read-only drive is refused ----------
  const second = await ops.planSceneFolders(script, parent, template);
  assert.deepEqual(
    second.plan.rows.map((row) => row.status),
    ["create", "exists", "create"],
  );
  readOnly = true;
  await assert.rejects(ops.applySceneFolders(script, template, second.plan), isError("denied"));
  readOnly = false;

  // ---------- Approved: the folders are made, journaled, and the script is attached ----------
  const made = await ops.applySceneFolders(script, template, second.plan);
  assert.deepEqual(made, { created: 2, existing: 1 });
  for (const name of names) assert.equal(await exists(`Harbor/${name}`), true);
  const created = (await journal.entries()).filter((e) => e.action === "create");
  assert.deepEqual(
    created.map((e) => e.status),
    ["done"],
    "the journal keeps one line per change: planned first, then done",
  );
  assert.deepEqual(
    created[0]?.ops.map((op) => [op.from, op.to?.path, op.fingerprint]),
    [
      [null, `Harbor/${names[0]}`, "dir"],
      [null, `Harbor/${names[2]}`, "dir"],
    ],
  );
  const attached = await ops.listScriptAttachments();
  assert.equal(attached.length, 1);
  assert.deepEqual(
    [attached[0]?.folder, attached[0]?.script, attached[0]?.template, attached[0]?.sceneCount],
    [parent, script, template, 3],
  );
  const onDisk = scriptAttachmentsFileSchema.parse(
    JSON.parse(await fs.readFile(scriptsFile, "utf8")),
  );
  assert.equal(onDisk.attachments[0]?.title, "Harbor Lights");
  assert.ok(notices.at(-1)?.text.includes("Made 2 scene folders; 1 were already there"));

  // Doing it again makes nothing and keeps one attachment.
  const again = await ops.planSceneFolders(script, parent, template);
  assert.deepEqual(await ops.applySceneFolders(script, template, again.plan), {
    created: 0,
    existing: 3,
  });
  assert.equal((await ops.listScriptAttachments()).length, 1);

  // ---------- Sorting: a plan with reasons, nothing moved yet ----------
  await write("Harbor/HL_Sc001_T01.mov", "OFFICE TAKE 1");
  await write("Harbor/2-1.mov", "PIER TAKE 1");
  await write("Harbor/A003_C012.mov", "CAMERA NAME");
  // The name is already taken in scene 1's folder.
  await write(`Harbor/${names[0]}/HL_Sc001_T01.mov`, "ALREADY THERE");

  const sort = await ops.planSceneSort(parent, null);
  assert.equal(sort.missingFolders, 0);
  assert.deepEqual(
    sort.moves.map((m) => [m.item.path, m.folder, m.evidence, m.confidence]).sort(),
    [
      ["Harbor/2-1.mov", names[1], "name", "likely"],
      ["Harbor/HL_Sc001_T01.mov", names[0], "name", "exact"],
    ],
  );
  assert.ok(sort.moves.every((m) => m.why.length > 0));
  assert.deepEqual(
    sort.unplaced.map((u) => u.item.path),
    ["Harbor/A003_C012.mov"],
    "the script and the scene folders are not offered; a camera name has no scene",
  );
  assert.equal(await exists("Harbor/2-1.mov"), true);

  // ---------- A move the plan didn't propose is refused ----------
  await assert.rejects(
    ops.applySceneSort(parent, [{ item: ref("Harbor/2-1.mov"), folder: names[2] ?? "" }]),
    isError("invalid"),
  );
  await assert.rejects(
    ops.applySceneSort(parent, [{ item: ref("Harbor/A003_C012.mov"), folder: names[0] ?? "" }]),
    isError("invalid"),
  );
  assert.equal(await exists("Harbor/2-1.mov"), true);
  assert.equal(await exists("Harbor/A003_C012.mov"), true);

  // ---------- Approved: moved, never onto another file ----------
  const before = (await journal.entries()).length;
  const sorted = await ops.applySceneSort(
    parent,
    sort.moves.map((m) => ({ item: m.item, folder: m.folder })),
  );
  assert.deepEqual(sorted, { moved: 2, renamed: 1 });
  assert.equal(await exists("Harbor/2-1.mov"), false);
  assert.equal(await fs.readFile(abs(`Harbor/${names[1]}/2-1.mov`), "utf8"), "PIER TAKE 1");
  assert.equal(
    await fs.readFile(abs(`Harbor/${names[0]}/HL_Sc001_T01.mov`), "utf8"),
    "ALREADY THERE",
  );
  assert.equal(
    await fs.readFile(abs(`Harbor/${names[0]}/HL_Sc001_T01_2.mov`), "utf8"),
    "OFFICE TAKE 1",
  );
  const moveEntries = (await journal.entries()).slice(before);
  assert.deepEqual(
    moveEntries.map((e) => [e.action, e.status, e.ops.length]),
    [["move", "done", 2]],
  );
  // Sorted items are not offered again.
  const after = await ops.planSceneSort(parent, null);
  assert.deepEqual(after.moves, []);
  const inPlace = await ops.planSceneSort(parent, [ref(`Harbor/${names[1]}/2-1.mov`)]);
  assert.deepEqual(inPlace.moves, []);
  assert.match(inPlace.unplaced[0]?.reason ?? "", /already in its scene folder/);

  // ---------- Undo: the shots go back, then the empty folders go to the trash ----------
  assert.equal((await ops.undoLast()).status, "undone");
  assert.equal(await fs.readFile(abs("Harbor/2-1.mov"), "utf8"), "PIER TAKE 1");
  assert.equal(await fs.readFile(abs("Harbor/HL_Sc001_T01.mov"), "utf8"), "OFFICE TAKE 1");
  assert.equal(await exists(`Harbor/${names[0]}/HL_Sc001_T01_2.mov`), false);

  questions.length = 0;
  const undone = await ops.undoLast();
  assert.deepEqual(undone, { status: "undone", count: 1 });
  assert.equal(questions[0]?.message, "Undo the last new folders?");
  assert.match(questions[0]?.detail ?? "", /1 folder has things in it now/);
  assert.equal(await exists(`Harbor/${names[2]}`), false, "the empty folder Vault made is gone");
  assert.equal(await exists(`Harbor/${names[0]}`), true, "a folder with a file in it stays");
  assert.equal(await exists(`Harbor/${names[1]}`), true, "a folder Vault didn't make stays");

  // ---------- Detach forgets the script and touches no files ----------
  await ops.detachScript(parent);
  assert.deepEqual(await ops.listScriptAttachments(), []);
  assert.equal(await exists("Harbor/harbor.fountain"), true);
  await assert.rejects(ops.planSceneSort(parent, null), isError("invalid"));

  console.log("scenes.test.ts: ok");
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
