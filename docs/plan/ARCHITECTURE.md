# Maiden Vault — architecture

## Shape of the system

```
                    ┌──────────────────────────── packages/core ────────────────────────────┐
                    │ Zod schemas · rename engine · organize rules · timecode · fingerprint │
                    └───────────────┬───────────────────────┬───────────────────────┬───────┘
                                    │                       │                       │
                 ┌──────────────────▼───────┐   ┌───────────▼──────────┐  ┌─────────▼──────────┐
                 │ packages/ui (React)      │   │ packages/ui (React)  │  │ apps/mobile (Expo) │
                 │ in apps/desktop renderer │   │ in apps/web          │  │ React Native UI    │
                 └──────────┬───────────────┘   └───────────┬──────────┘  └─────────┬──────────┘
                            │ Source interface              │ Source interface      │ Source interface
                ┌───────────▼───────────┐       ┌───────────▼──────────┐  ┌─────────▼──────────┐
                │ LocalSource (IPC)     │       │ CloudSource (HTTPS)  │  │ CloudSource        │
                │ + CloudSource         │       │ (+ RelaySource, P5)  │  │ (+ RelaySource, P5)│
                └───────────┬───────────┘       └───────────┬──────────┘  └─────────┬──────────┘
                            │                               │                       │
   ┌────────────────────────▼────────────────────────┐      │                       │
   │ apps/desktop main process = the "local agent"   │      │                       │
   │ volumes · fs walk · watcher · SQLite catalog ·  │      │                       │
   │ ffprobe/ffmpeg thumbs + proxies · XMP sidecars ·│      │                       │
   │ undo journal · Maiden + MaidenPlayer bridges    │      │                       │
   └────────────────────────┬────────────────────────┘      │                       │
                            └───────────────┬───────────────┴───────────────────────┘
                                            ▼
                         Supabase (auth, projects, notes, ratings, QC links, shares)
                         Cloudflare R2 (files, thumbnails, HLS proxies)
```

The UI never touches the file system or the network directly. It talks to a **Source**.
Desktop, web and phone differ only in which Sources they plug in.

## Repo layout (`Maidendev/vault`)

```
vault/
  CLAUDE.md
  package.json                 npm workspaces: packages/*, apps/*
  tsconfig.base.json
  docs/plan/                   this plan + design/ sources
  assets/brand/                Maiden logos (transparent PNGs)
  reference/                   read-only copies of Maiden and MaidenPlayer files the plan uses
  packages/
    core/                      pure TypeScript, no Node or DOM imports
      src/schemas/             volume, entry, asset, project, note, qc, collection, rename, organize, journal
      src/rename/              template parser + renderer + clash resolver
      src/organize/            rule matcher → proposed moves
      src/time/                rational rate, frames ⇄ timecode (port Maiden's shared/rational-time.ts and shared/timecode.ts)
      src/fingerprint.ts       fingerprint spec (hashing lives in desktop)
      src/source.ts            the Source interface
      tests/*.test.ts
    ui/                        React components shared by desktop and web
      src/tokens.css           Maiden dark theme tokens
      src/shell/               AppShell, Workspace (dockable panels), TopBar, Sidebar, PreviewPanel, DetailsPanel
      src/browse/              Grid, List, Filmstrip, Thumb, Breadcrumb, FilterChips
      src/player/              Player, Transport, Scrubber, NoteMarkers
      src/inspector/           InfoTab, NotesTab, QcTab, VersionsTab
      src/organize/            RenameDialog, OrganizeReview, CollectionsPanel
      src/projects/            ProjectGrid, ProjectCard, CoverPicker
  apps/
    desktop/                   Electron
      src/main/                volumes, fs, watcher, catalog (SQLite), media (ffmpeg), xmp, journal, bridges, ipc
      src/preload/             typed contextBridge
      src/renderer/            mounts packages/ui with LocalSource + CloudSource
    web/                       Vite; mounts packages/ui with CloudSource
    mobile/                    Expo; its own RN screens, imports packages/core
    (server code for cloud lives in Maiden's server or Supabase edge functions — see INTEGRATIONS.md)
```

## Stack

Match Maiden's versions where both use a package (from `PokitEncoder-Desk/package.json`).

| Area | Choice | Notes |
|---|---|---|
| Language | TypeScript 5.6, strict | Same as Maiden. |
| UI | React 18, Vite 5, Tailwind 3, lucide-react, wouter, TanStack Query 5 | Same as Maiden's client. |
| Large lists | `@tanstack/react-virtual` | Grids of 10k+ items. |
| Schemas | Zod 3 | Same as Maiden. |
| Desktop shell | Electron 41 (Maiden's major), electron-builder | appId `com.maidenmedia.vault` (new identity — pick once, never change). |
| Local index | `node:sqlite` (the SQLite built into Node and Electron) with FTS5 | Changed 17 Dec 2026 from `better-sqlite3`: checked working with FTS5 in Node 24 and Electron 41, so no dependency and no native module to rebuild per installer. Node has not always marked this module stable: VERIFY its status and that it still loads on each Electron upgrade (the catalog test covers plain Node; the self-check covers Electron). If it is ever dropped, `better-sqlite3` fits behind the same `Catalog` interface. |
| Folder watching | `@parcel/watcher` | Native, handles very large trees better than chokidar. |
| Volumes | Windows: direct `Win32_LogicalDisk` and bus-type queries through PowerShell. macOS, Linux: `systeminformation` (`fsSize`, `blockDevices`). Mounts noticed by a cheap one-second poll. | Changed 1 Dec 2026: on a 9-drive Windows workstation `systeminformation` took over 3 s and reported USB hard drives as internal. VERIFY the macOS and Linux path on real machines, and Windows network drives. |
| Media | `ffmpeg-static`, `ffprobe-static` | As MaidenPlayer bundles them. Argument arrays only. |
| Phone | Expo (current SDK), `expo-video`, `expo-file-system`, `expo-router` | EAS Build for store builds. |
| Cloud | `@supabase/supabase-js`, `@aws-sdk/client-s3` + presigner on the server side | Never ship R2 keys to a client. |
| Tests | `tsx` + `node:assert` | Like `PokitEncoder-Desk/shared/tests/`. Playwright for desktop smoke later. |

## The Source interface

Every Source implements the same contract (types from `packages/core`):

```ts
interface Source {
  id: string;                       // "local", "cloud", "relay:<deviceId>"
  listVolumes(): Promise<Volume[]>;
  watchVolumes(cb: () => void): Unsubscribe;                       // a drive was mounted or ejected (added in Phase 1)
  list(dir: EntryRef, opts: ListOptions): Promise<ListPage>;      // paged, sorted, filtered
  stat(ref: EntryRef): Promise<Entry>;
  probe(ref: EntryRef): Promise<MediaInfo>;                        // cached
  thumb(ref: EntryRef, size: ThumbSize): Promise<string>;         // URL the UI can load; size is small | medium | large | preview (160, 320, 640, 1,600 px)
  playable(ref: EntryRef, opts?: Partial<PlayOptions>): Promise<PlaybackPlan>; // native | proxy {progress, ready, error} | stream | external; ask again to follow a proxy
  sequence(ref: EntryRef): Promise<SequenceInfo | null>;           // the run of numbered frames around an image, or null
  search(q: SearchQuery): Promise<ListPage>;
  planRename(refs: EntryRef[], rule: RenameRule): Promise<RenamePlan>;
  planOrganize(scope: EntryRef, rules: OrganizeRule[]): Promise<OrganizePlan>;
  apply(plan: RenamePlan | OrganizePlan): Promise<JournalEntry>;  // only after user approval
  undo(journalId: string): Promise<void>;
  watch(dir: EntryRef, cb: (e: ChangeEvent) => void): Unsubscribe;
}
```

`plan*` never touches disk. `apply` takes a plan the user saw and approved, writes a
journal entry first, then performs it.

## Desktop main process (the local agent)

| Module | Job |
|---|---|
| `volumes` | List mounted volumes (internal, external, network, optical), name, mount path, kind, total/free; notice mount and unmount. macOS: `/Volumes` + `diskutil`; Windows: drive letters + UNC shares; Linux: `/proc/mounts`. |
| `fs` | Paged directory listing with stat; hides OS junk (`.DS_Store`, `Thumbs.db`, `._*`); detects image sequences and IMF/DCP packages; never follows symlinks out of a volume without saying so. |
| `catalog` | SQLite in the app's data folder: `entries` (path, volume, size, mtime, kind, fingerprint), `media` (probe JSON), `user_meta` (rating, label, keywords, custom), `collections`, `journal`, FTS5 index on names, keywords and notes. Catalog is a cache: deleting it loses nothing that isn't also in XMP or the cloud. |
| `indexer` | Background crawl of watched roots with a work limiter (low priority, pauses on battery or during playback). |
| `media` | ffprobe → `MediaInfo`; poster frame + 10-frame hover sprite; waveform PNG for audio; proxy (H.264, seekable) for clips Chromium can't play. Cache keyed by path + size + mtime, as MaidenPlayer does. **Built so far (1 Dec 2026):** the `vault-media://` protocol (files with byte ranges, cached pictures) and poster frames from `ffmpeg-static`; PNG and JPEG are shrunk in-process; macOS asks QuickLook. Electron's `createThumbnailFromPath` is not used on Windows: it failed for every video tried. |
| `xmp` | Read and write `xmp:Rating`, `xmp:Label`, `dc:subject` in `<file>.xmp` sidecars. VERIFY the exact sidecar naming Bridge and Premiere expect per format before shipping. |
| `journal` | Append-only log of every rename, move, copy and delete with before/after paths and fingerprints; undo replays it backwards. |
| `bridges` | Maiden (HTTP to its local server), MaidenPlayer (`.maidenplaylist` + open), OS drag-out via `webContents.startDrag`. |
| `ipc` | One handler per Source method; every payload parsed with the core schema on the way in and out. |
| `content` (sending built 17 Dec 2026 in `apps/desktop/src/main/content/`; search is slice 6) | Content search through Twelve Labs (INTEGRATIONS.md section 4): the chosen content folders, a queue that makes a small copy of each clip with ffmpeg, uploads it, waits for indexing and records the ids against the file's fingerprint in the catalog; search that turns Twelve Labs' answers back into local files and frame ranges; `ai-audit.jsonl`. The Twelve Labs key is Maiden's and is built into the installer (decided 17 Dec 2026, replacing the 16 Dec plan of a hosted server): the release workflow writes it into the main-process build from a GitHub secret, it is never in git, the preload or the page, and a build without it has content search off. This module calls Twelve Labs from the main process; there is no sign-in, server or usage cap, and the only cost control is that indexing is on only for folders the person chose. Uses the work limiter (pauses during playback and on battery). Plain HTTPS from the main process, no SDK. |
| `script` (planned) | Reads a `.fountain` or `.fdx` file (size-capped, never a link), hands the text to `core/script`, and turns the scene-folder and scene-sort plans into journaled folder creation and moves through `ops`. |

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for the
renderer, a CSP that allows only the app's own origin, the `vault-media://` protocol for
thumbnails and proxies, and Maiden Cloud's API host.

## File identity — keeping files connected

A **fingerprint** is `size` + `mtime` + xxhash64 of the first and last 1 MiB. It's cheap
enough to compute during indexing. When a file disappears from its path:

1. Look for the same fingerprint elsewhere on watched volumes (and on the same volume under a
   new mount point or drive letter).
2. One match → propose the relink. Several → show them. None → mark offline.
3. Relinks go through the journal like any other change.

Maiden uses the same idea for proxies (`sourceSize` + `sourceMtime`) and "Reconnect media".

## Cloud (Phase 5)

- **Auth:** Supabase, same project as Maiden; approval flow already exists
  (`supabase/functions/approve-user`).
- **Metadata:** new tables `vault_projects`, `vault_items`, `vault_notes`,
  `vault_versions`, `vault_shares`, `vault_user_meta` with RLS by organisation and
  project membership. Migrations live in the Maiden repo's `supabase/migrations/` so there's
  one migration history (decide with the team).
- **Files:** R2 bucket, object key `org/<orgId>/proj/<projectId>/<itemId>/<version>/<name>`.
  Clients get presigned URLs from an edge function; R2 keys stay on the server.
- **Proxies for web and phone:** HLS (CMAF) ladder made after upload. Which machine makes them
  is an open question (README).
- **Sync:** notes are append-only events; rating, label and keywords are last-writer-wins
  per field with `updatedAt`. The desktop catalog mirrors cloud projects it has open.

## Relay (Phase 5, optional)

To see a computer's local drives from the web or phone, the desktop app opens an
authenticated outbound WebSocket to a relay (Supabase Realtime or a small service) and
answers `RelaySource` calls for the signed-in user only. Read-only by default; thumbnails
and proxies stream through the relay. Off unless the user turns it on.

## Performance targets

- First paint of a folder with 5k files: under 300 ms from the catalog, thumbnails
  streaming in after.
- Thumbnail generation never blocks playback; at most 2 ffmpeg workers on battery, 4 on
  power (match Maiden's `work-limiter` idea).
- Grid scrolls at 60 fps with 50k items (virtualised).
- Indexing a 1M-file RAID runs in the background and survives restarts.
