# Maiden Vault — data model

These are the contracts in `packages/core/src/schemas/`. Every IPC call, HTTP body, file
read from disk and cloud row is parsed with them. Sketches below; tighten limits when
building. Asset kinds stay compatible with Maiden's `ASSET_KINDS`
(`PokitEncoder-Desk/shared/projects-schema.ts`), with `package` added for IMF/DCP.

## Time

```ts
// Port of Maiden's shared/rational-time.ts — frames are integers, rates are rational.
export const rateSchema = z.object({ num: z.number().int().positive(), den: z.number().int().positive() });
export const frameRefSchema = z.object({
  frame: z.number().int().min(0),       // frames from the start of the media
  rate: rateSchema,                     // e.g. {num: 24000, den: 1001}
  dropFrame: z.boolean().default(false) // display only
});
```

## Volumes and entries

```ts
export const VOLUME_KINDS = ["internal", "external", "network", "optical", "cloud", "relay"] as const;
export const volumeSchema = z.object({
  id: z.string(),                 // stable: volume UUID / serial, not the mount path
  name: z.string(),               // "RAID_01"
  mountPath: z.string(),          // "/Volumes/RAID_01", "D:\\", "\\\\nas-edit\\Media"
  kind: z.enum(VOLUME_KINDS),
  totalBytes: z.number().nullable(),
  freeBytes: z.number().nullable(),
  readOnly: z.boolean(),
  ejectable: z.boolean(),
});

export const ENTRY_KINDS = ["folder", "video", "audio", "image", "sequence", "caption", "package", "document", "other"] as const;
// path is relative to the volume's mount point, forward slashes on every OS, "" = the volume's
// top folder (decided 1 Dec 2026; see packages/core/src/paths.ts). No "..", no backslashes.
export const entryRefSchema = z.object({ sourceId: z.string(), volumeId: z.string(), path: z.string() });
export const entrySchema = z.object({
  ref: entryRefSchema,
  name: z.string(),
  kind: z.enum(ENTRY_KINDS),
  size: z.number().nullable(),    // bytes; folders: null until counted
  mtime: z.string(),              // ISO 8601
  ctime: z.string().nullable(),
  fingerprint: z.string().nullable(),
  sequence: z.object({ pattern: z.string(), start: z.number().int(), count: z.number().int(), rate: rateSchema }).nullable(),
  package: z.object({ type: z.enum(["IMF", "DCP"]), cplCount: z.number().int(), title: z.string().nullable() }).nullable(),
  offline: z.boolean().default(false),
});
```

## Listing, search and IPC (added in Phase 0)

The Source interface names `ListOptions`, `ListPage`, `SearchQuery`, `ThumbSize`,
`PlaybackPlan` and `ChangeEvent` without sketching them. First versions now live in
`packages/core/src/schemas/listing.ts` and `search.ts`; the last three are placeholders
until Phase 2, except `ThumbSize`, which is now real: `small | medium | large | preview`
(160, 320, 640 and 1,600 px on the longest side). The desktop IPC contract (channel names, request and reply schemas, and the
`{ ok, value } | { ok: false, error: { code, message } }` envelope every reply uses) is in
`schemas/ipc.ts`.

## Media info (from ffprobe, stored once per fingerprint)

```ts
// Extended in Phase 1 for the Details panel (schemas/media.ts has the full, current shape):
// durationSeconds, bitrateKbps, createdAt, encoder; video also has tag, level, dar, pixelFormat,
// alpha, bitrateKbps, gop {structure, keyframeInterval, bFrames}; audio also has profile,
// bitrateKbps, language; width, height, channels and sampleRate may be null.
export const mediaInfoSchema = z.object({
  container: z.string(),
  durationFrames: z.number().int().nullable(),
  rate: rateSchema.nullable(),
  startTimecode: z.string().nullable(),   // "01:00:00:00"
  reel: z.string().nullable(),
  video: z.object({
    codec: z.string(), profile: z.string().nullable(),
    width: z.number().int(), height: z.number().int(),
    sar: z.string().nullable(), bitDepth: z.number().int().nullable(), chroma: z.string().nullable(),
    scan: z.enum(["progressive", "tff", "bff"]).nullable(),
    colour: z.object({ primaries: z.string().nullable(), transfer: z.string().nullable(), matrix: z.string().nullable(), range: z.string().nullable() }),
    hdr: z.enum(["none", "HDR10", "HDR10+", "HLG", "DolbyVision"]).nullable(),
  }).nullable(),
  audio: z.array(z.object({ codec: z.string(), channels: z.number().int(), layout: z.string().nullable(), sampleRate: z.number().int(), bitDepth: z.number().int().nullable() })),
  captions: z.array(z.object({ format: z.string(), language: z.string().nullable() })),
  camera: z.object({ make: z.string().nullable(), model: z.string().nullable(), clip: z.string().nullable() }).nullable(),
  probedAt: z.string(),
});
```

## User metadata (also written to XMP sidecars)

```ts
export const COLOR_LABELS = ["none", "red", "orange", "yellow", "green", "blue", "purple"] as const;
export const userMetaSchema = z.object({
  rating: z.number().int().min(0).max(5),
  label: z.enum(COLOR_LABELS),
  keywords: z.array(z.string().max(64)).max(200),
  title: z.string().max(400).nullable(),
  description: z.string().max(4000).nullable(),
  custom: z.record(z.string(), z.string().max(400)),   // scene, take, camera, per-project fields
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
});
```

## Projects

```ts
export const projectSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  type: z.string().max(60).nullable(),        // Feature, Series, Commercial…
  cover: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("frame"), item: entryRefSchema, at: frameRefSchema }),
    z.object({ kind: z.literal("image"), url: z.string() }),
    z.object({ kind: z.literal("latestApproved") }),
  ]).nullable(),
  roots: z.array(entryRefSchema),             // linked folders, local or cloud
  folderTemplate: z.array(z.string()).optional(),
  maidenProjectId: z.string().nullable(),     // link to Maiden's own project, if any
  status: z.enum(["active", "delivered", "archived"]),
  createdAt: z.string(), updatedAt: z.string(),
});
```

## Versions, notes and approvals

```ts
export const versionStackSchema = z.object({
  id: z.string(), projectId: z.string(), name: z.string(),   // "HL_Trailer"
  versions: z.array(z.object({
    n: z.number().int().min(1), item: entryRefSchema,
    status: z.enum(["inReview", "changesRequested", "approved", "superseded"]),
    addedAt: z.string(),
  })),
});

export const noteSchema = z.object({
  id: z.string(), projectId: z.string(), item: entryRefSchema, version: z.number().int().nullable(),
  at: frameRefSchema.nullable(),               // null = note on the whole file
  until: frameRefSchema.nullable(),            // range notes
  drawing: z.array(z.object({                  // normalised 0–1 coordinates
    tool: z.enum(["pen", "arrow", "rect", "ellipse"]), color: z.string(), points: z.array(z.tuple([z.number(), z.number()])),
  })).max(50).nullable(),
  text: z.string().min(1).max(4000),
  author: z.object({ id: z.string(), name: z.string() }),
  parentId: z.string().nullable(),             // replies
  internal: z.boolean(),
  resolved: z.boolean(),
  createdAt: z.string(),
});

export const approvalSchema = z.object({
  stackId: z.string(), version: z.number().int(), reviewer: z.object({ id: z.string(), name: z.string() }),
  decision: z.enum(["approved", "changesRequested"]), comment: z.string().max(2000).nullable(), at: z.string(),
});
```

## QC links (read from Maiden, not owned by Vault)

```ts
export const qcLinkSchema = z.object({
  item: entryRefSchema,
  maidenAssetId: z.string(),
  reports: z.array(z.object({
    version: z.string(),                       // "report-0003" (Maiden's key)
    verdict: z.enum(["pass", "warn", "fail"]),
    errors: z.number().int(), warnings: z.number().int(),
    spec: z.string().nullable(),               // spec name as Maiden reports it; never invented here
    createdAt: z.string(),
  })),
});
```

## Collections

```ts
export const collectionSchema = z.object({
  id: z.string(), projectId: z.string().nullable(), name: z.string().max(120),
  kind: z.enum(["manual", "smart"]),
  items: z.array(entryRefSchema).optional(),   // manual
  query: z.lazy(() => searchQuerySchema).optional(), // smart
});
```

## Rename and organize

```ts
export const renameRuleSchema = z.object({
  template: z.string().min(1).max(400),        // "{project}_{date}_{reel}_{clip}"
  case: z.enum(["keep", "upper", "lower"]),
  spaces: z.enum(["keep", "underscore", "hyphen"]),
  counterStart: z.number().int().min(0),
  find: z.string().max(400).nullable(), replace: z.string().max(400).nullable(), regex: z.boolean(),
  onDisk: z.boolean(),                         // false = only the name shown in Vault
});
export const renamePlanSchema = z.object({
  rows: z.array(z.object({
    item: entryRefSchema, from: z.string(), to: z.string(),
    status: z.enum(["ok", "clashResolved", "unchanged", "invalid"]), reason: z.string().nullable(),
  })),
});

export const organizeRuleSchema = z.object({
  id: z.string(), name: z.string(),
  when: z.object({ kinds: z.array(z.enum(ENTRY_KINDS)).optional(), nameMatches: z.string().optional(), hasMeta: z.array(z.string()).optional() }),
  to: z.string(),                              // "02_Dailies/Day {shootDay}/{camera}"
});
export const organizePlanSchema = z.object({
  moves: z.array(z.object({ item: entryRefSchema, to: z.string(), ruleId: z.string(), why: z.string() })),
  unplaced: z.array(z.object({ item: entryRefSchema, reason: z.string() })),
});
```

## Journal (undo)

```ts
export const journalEntrySchema = z.object({
  id: z.string(), at: z.string(), by: z.string().nullable(),
  action: z.enum(["rename", "move", "copy", "create", "trash", "relink", "metaEdit"]),  // "trash" = moved to the OS trash; Vault never deletes; "create" = a new file Vault made (a zip)
  status: z.enum(["planned", "done", "failed"]),  // written "planned" before the change, again after
  ops: z.array(z.object({
    from: entryRefSchema.nullable(),  // null when a dropped-in source isn't on a drive Vault knows
    to: entryRefSchema.nullable(),
    fingerprint: z.string().nullable(),  // "size:mtimeMs" of what was created, so undo can tell if it changed
  })),
  undoneAt: z.string().nullable(),
});
```

The journal is a file of these entries, one JSON line each, in the app's own data folder
(`journal.jsonl`), append-only; the last line for an `id` is its current state. Today it records
zips, copies dropped in, and batch renames; undo (File ▸ Undo Last File Change) moves what was
created to the OS trash, or for a `rename` puts each item back under its old name (`from` is the
old reference, `to` the new one, `fingerprint` the file's `size:mtimeMs`, or `dir`), and leaves
alone anything that has changed since.

Search results use the same `ListPage` as a folder listing; a search adds `truncated` (it stopped
at the match limit or the time limit).

## MaidenPlayer playlist (written by Vault, owned by MaidenPlayer)

Matches `pokit-player/src/playlists.js`:

```json
{ "version": 1, "name": "Day 03 selects", "repeat": false,
  "modified": "2026-11-26T07:30:00.000Z",
  "items": [{ "path": "/Volumes/RAID_01/Harbor Lights/02_Dailies/Day 03/A003_C012_0412XY.mov" }] }
```
