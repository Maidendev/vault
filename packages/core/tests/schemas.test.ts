import assert from "node:assert/strict";
import {
  BaseSource,
  DEFAULT_LIST_OPTIONS,
  SourceError,
  collectionSchema,
  entryRefSchema,
  entrySchema,
  frameRefSchema,
  ipcResultSchema,
  journalEntrySchema,
  listOptionsSchema,
  listRequestSchema,
  listVolumesResponseSchema,
  maidenPlaylistSchema,
  noteSchema,
  projectSchema,
  qcLinkSchema,
  userMetaSchema,
  volumeSchema,
  type ListPage,
  type Unsubscribe,
  type Volume,
} from "../src";
import { test } from "./_harness";

const ref = { sourceId: "local", volumeId: "win-0AAD4FBD", path: "Harbor Lights/02_Dailies" };
const R23 = { num: 24000, den: 1001 };

test("volume", () => {
  const volume = volumeSchema.parse({
    id: "win-0AAD4FBD",
    name: "SERVER-2 (F:)",
    mountPath: "F:\\",
    kind: "internal",
    totalBytes: 12000119746560,
    freeBytes: 7832941694976,
    readOnly: false,
    ejectable: false,
  });
  assert.equal(volume.kind, "internal");
  assert.equal(volumeSchema.safeParse({ ...volume, kind: "floppy" }).success, false);
  assert.equal(volumeSchema.safeParse({ ...volume, freeBytes: -1 }).success, false);
  assert.equal(
    volumeSchema.safeParse({ ...volume, totalBytes: null, freeBytes: null }).success,
    true,
  );
});

test("entry refs are relative to their volume, forward slashes only", () => {
  assert.equal(entryRefSchema.safeParse(ref).success, true);
  assert.equal(entryRefSchema.safeParse({ ...ref, path: "" }).success, true);
  for (const path of ["../secrets", "a/../../b", "a\\b", "/abs", "C:\\Users", "a/", "a//b"]) {
    assert.equal(entryRefSchema.safeParse({ ...ref, path }).success, false, path);
  }
  assert.equal(entryRefSchema.safeParse({ ...ref, sourceId: "" }).success, false);
});

test("entry: a folder's size is null until counted", () => {
  const folder = entrySchema.parse({
    ref,
    name: "02_Dailies",
    kind: "folder",
    size: null,
    mtime: "2026-11-26T07:30:00.000Z",
    ctime: null,
    fingerprint: null,
    sequence: null,
    package: null,
  });
  assert.equal(folder.offline, false);
  assert.equal(entrySchema.safeParse({ ...folder, kind: "movie" }).success, false);
  assert.equal(entrySchema.safeParse({ ...folder, size: -5 }).success, false);
});

test("list options and the IPC request", () => {
  assert.equal(listOptionsSchema.safeParse(DEFAULT_LIST_OPTIONS).success, true);
  assert.equal(listOptionsSchema.safeParse({ ...DEFAULT_LIST_OPTIONS, limit: 0 }).success, false);
  assert.equal(
    listOptionsSchema.safeParse({ ...DEFAULT_LIST_OPTIONS, limit: 100000 }).success,
    false,
  );
  assert.equal(listRequestSchema.safeParse({ dir: ref, opts: DEFAULT_LIST_OPTIONS }).success, true);
  assert.equal(listRequestSchema.safeParse({ dir: ref }).success, false);
  assert.equal(listRequestSchema.safeParse("F:\\").success, false);
});

test("IPC result envelope", () => {
  const schema = ipcResultSchema(listVolumesResponseSchema);
  assert.equal(schema.safeParse({ ok: true, value: [] }).success, true);
  assert.equal(
    schema.safeParse({ ok: false, error: { code: "denied", message: "No permission" } }).success,
    true,
  );
  assert.equal(
    schema.safeParse({ ok: false, error: { code: "weird", message: "x" } }).success,
    false,
  );
  assert.equal(schema.safeParse({ ok: true, value: [{ id: "x" }] }).success, false);
});

test("frame refs default to non-drop", () => {
  assert.equal(frameRefSchema.parse({ frame: 12, rate: R23 }).dropFrame, false);
  assert.equal(frameRefSchema.safeParse({ frame: 1.5, rate: R23 }).success, false);
  assert.equal(frameRefSchema.safeParse({ frame: 1, rate: { num: 24, den: 0 } }).success, false);
});

test("project, note, QC link, user metadata, collection", () => {
  const project = projectSchema.parse({
    id: "p1",
    name: "Harbor Lights",
    type: "Feature",
    cover: { kind: "frame", item: ref, at: { frame: 240, rate: R23 } },
    roots: [ref],
    maidenProjectId: null,
    status: "active",
    createdAt: "2026-11-26T07:30:00.000Z",
    updatedAt: "2026-11-26T07:30:00.000Z",
  });
  assert.equal(project.cover?.kind, "frame");
  assert.equal(projectSchema.safeParse({ ...project, name: "" }).success, false);

  const note = {
    id: "n1",
    projectId: "p1",
    item: ref,
    version: 7,
    at: { frame: 86400 + 41 * 24 + 3, rate: R23 },
    until: null,
    drawing: [
      {
        tool: "arrow",
        color: "#ffcc00",
        points: [
          [0.1, 0.2],
          [0.4, 0.5],
        ],
      },
    ],
    text: "Focus buzz here.",
    author: { id: "u1", name: "MK" },
    parentId: null,
    internal: true,
    resolved: false,
    createdAt: "2026-11-26T07:30:00.000Z",
  };
  assert.equal(noteSchema.safeParse(note).success, true);
  assert.equal(noteSchema.safeParse({ ...note, text: "" }).success, false);

  assert.equal(
    qcLinkSchema.safeParse({
      item: ref,
      maidenAssetId: "a1",
      reports: [
        {
          version: "report-0003",
          verdict: "warn",
          errors: 0,
          warnings: 2,
          spec: null,
          createdAt: "2026-11-26T07:30:00.000Z",
        },
      ],
    }).success,
    true,
  );

  const meta = {
    rating: 4,
    label: "green",
    keywords: ["harbor", "dusk"],
    title: null,
    description: null,
    custom: { scene: "12" },
    updatedAt: "2026-11-26T07:30:00.000Z",
    updatedBy: null,
  };
  assert.equal(userMetaSchema.safeParse(meta).success, true);
  assert.equal(userMetaSchema.safeParse({ ...meta, rating: 6 }).success, false);

  assert.equal(
    collectionSchema.safeParse({
      id: "c1",
      projectId: null,
      name: "Unrated",
      kind: "smart",
      query: {
        text: "",
        scope: null,
        kinds: null,
        ratingMin: null,
        unrated: true,
        labels: null,
        qcVerdicts: null,
        addedSince: null,
        cursor: null,
        limit: 500,
      },
    }).success,
    true,
  );
});

test("journal: files go to the trash, never deleted", () => {
  const entry = {
    id: "j1",
    at: "2026-11-26T07:30:00.000Z",
    by: null,
    action: "trash",
    status: "done",
    ops: [{ from: ref, to: null, fingerprint: null }],
    undoneAt: null,
  };
  assert.equal(journalEntrySchema.safeParse(entry).success, true);
  assert.equal(journalEntrySchema.safeParse({ ...entry, action: "delete" }).success, false);
  // A change is written as "planned" first; anything else isn't a state.
  assert.equal(journalEntrySchema.safeParse({ ...entry, status: "planned" }).success, true);
  assert.equal(journalEntrySchema.safeParse({ ...entry, status: "maybe" }).success, false);
  assert.equal(journalEntrySchema.safeParse({ ...entry, status: undefined }).success, false);
  // A zip Vault made, and a copy whose source isn't on a known drive.
  assert.equal(journalEntrySchema.safeParse({ ...entry, action: "create" }).success, true);
  assert.equal(
    journalEntrySchema.safeParse({
      ...entry,
      action: "copy",
      ops: [{ from: null, to: ref, fingerprint: "100:1700000000000" }],
    }).success,
    true,
  );
});

test("the MaidenPlayer playlist from DATA_MODEL.md", () => {
  const playlist = {
    version: 1,
    name: "Day 03 selects",
    repeat: false,
    modified: "2026-11-26T07:30:00.000Z",
    items: [{ path: "/Volumes/RAID_01/Harbor Lights/02_Dailies/Day 03/A003_C012_0412XY.mov" }],
  };
  assert.equal(maidenPlaylistSchema.safeParse(playlist).success, true);
  assert.equal(maidenPlaylistSchema.safeParse({ ...playlist, version: 2 }).success, false);
});

class StubSource extends BaseSource {
  readonly id = "stub";
  listVolumes(): Promise<Volume[]> {
    return Promise.resolve([]);
  }
  watchVolumes(): Unsubscribe {
    return () => {};
  }
  list(): Promise<ListPage> {
    return Promise.reject(new SourceError("notFound", "No such folder"));
  }
}

const stub = new StubSource();
await assert.rejects(
  () => stub.probe({ sourceId: "stub", volumeId: "v1", path: "clip.mov" }),
  (e: unknown) => e instanceof SourceError && e.code === "notImplemented",
);
await assert.rejects(
  () => stub.list(),
  (e: unknown) => e instanceof SourceError && e.code === "notFound",
);
