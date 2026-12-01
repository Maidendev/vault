# Maiden Vault — build phases

Build one phase at a time. Each phase ends with its checks passing, the Progress section
updated, and a commit. Don't start the next phase in the same commit.

---

## Phase 0 — Scaffold and core

**Build**
- npm workspaces: `packages/core`, `packages/ui`, `apps/desktop`, `apps/web`
  (`apps/mobile` as a README placeholder).
- `tsconfig.base.json` (strict), ESLint, Prettier, `npm test` running every `*.test.ts` with tsx.
- `packages/core`: all schemas from DATA_MODEL.md; time helpers ported from Maiden's
  `shared/rational-time.ts` and `shared/timecode.ts`; the rename engine.
- `packages/ui`: tokens.css, Tailwind config, AppShell with placeholder panels, logo assets.
- `apps/desktop`: Electron window "Maiden Vault", secure defaults, typed preload bridge.
- `apps/web`: Vite app rendering the shell with a `MockSource`.

**Rename engine tests (must pass)**
- `{project}_{date}_{reel}_{clip}` renders from metadata; extension kept.
- Missing token value → row `unchanged` with a reason, never an empty segment.
- `{counter:3}` pads and honours `counterStart`.
- Two rows produce the same name → second gets `_2`, status `clashResolved`.
- New name equals an existing file in the folder that isn't in the batch → clash.
- Characters illegal on Windows or macOS (`\ / : * ? " < > |`, control chars) replaced.
- Names over 255 bytes rejected (`invalid`).
- Case and spacing options; regex find/replace; a bad regex is reported, not thrown.

**Done when** `npm test` passes, the desktop window opens with the shell, the web app
renders the same shell.

---

## Phase 1 — Browse local drives

**Build**
- Volumes: list, usage, mount/unmount refresh (sidebar "This computer").
- Directory listing, paged; breadcrumb; back/forward; open folder; reveal in Finder/Explorer.
- Kinds from extension + sniffing; hide OS junk; detect image sequences and IMF/DCP packages.
- SQLite catalog (cache) + FTS5 search over names.
- Grid, list views; sort; filter chips; virtualised grid.
- Favorites (pin any folder).

**Checks**
- Plug in a USB drive → it appears within 3 s; eject → it goes, with no crash in an open view.
- A folder with 20k files lists its first page in under 300 ms from a warm catalog.
- A DPX sequence of 2k frames shows as one item. An IMF folder and a DCP folder show as packages.
- Unit tests: sequence detection, kind detection, junk filter, path normalisation on both
  separators.

---

## Phase 2 — Thumbnails, player, metadata

**Build**
- ffprobe → `MediaInfo` (cached by fingerprint).
- Poster thumbnails, hover-scrub sprites, audio waveforms, caption first-cue cards.
- Thumbnail queue with priorities (visible first) and the work limiter.
- Inspector player: native when Chromium can decode, else proxy (H.264) built on demand;
  transport, frame step, J/K/L, loop, timecode with start TC.
- Info tab laid out like MaidenPlayer's inspector.
- Open in MaidenPlayer (single file, by path argument).
- Drag out to other apps; drop in to copy or link.

**Checks**
- ProRes 4444, DNxHR in MXF, H.264, HEVC, WAV 5.1, SRT, TIFF, EXR all get thumbnails.
- A 23.976 clip with start TC 01:00:00:00 shows the right TC on frame 0 and on the last frame.
- Scrolling a 5k-item grid never stalls playback.
- Tests: probe parsing on fixture JSON (no ffmpeg in unit tests), TC conversions, plan for
  native vs proxy.

---

## Phase 3 — Projects and organizing

**Build**
- Projects: create, link folders (local), folder templates, covers (frame, upload).
- Import Maiden projects (`GET /api/projects`), keep `maidenProjectId`.
- Ratings, colour labels, keywords; XMP sidecar read/write.
- Collections and smart collections.
- Batch rename dialog (preview → approve → journal → apply → undo).
- Auto-organize: rules, watch Inbox, proposals, approve, journal, undo.
- Fingerprints and relink proposals.

**Checks**
- Rename 200 files on disk, then undo → every path and mtime back as before.
- Rating set in Vault shows in Adobe Bridge (manual check; record result in Progress).
- Move a project folder to another drive → Vault proposes the relink for every file.
- Tests: rule matching, organize plan, journal apply/undo on a temp folder, XMP round-trip.

---

## Phase 4 — Review and QC (desktop)

**Build**
- Review screen: big player, lanes (notes, QC, picture, audio), notes with drawings and
  ranges, replies, resolve, internal flag; versions stack and compare; approve / request
  changes (local only until Phase 5).
- QC: list Maiden reports per file, badges, issue markers, open in Maiden.
- Send to Maiden (paths, folders, sequences).
- Export to MaidenPlayer (`.maidenplaylist`) — plus the small player PRs in INTEGRATIONS.md.
- Notes export: CSV, marker EDL, PDF.

**Checks**
- A note at 01:00:41:03 on a 23.976 clip lands on the same frame after reopening and in the
  exported EDL.
- A file with a failing Maiden QC report shows "QC Fail" on its thumbnail and in the
  "QC failed" smart collection.
- Exported playlist opens in MaidenPlayer with the same order.

**MVP release:** signed desktop builds for macOS and Windows after Phase 4.

---

## Phase 5 — Cloud and web

**Build**
- Supabase sign-in (same accounts as Maiden).
- Migrations + RLS for the Vault tables.
- Upload to Maiden Cloud (resumable, checksum), presigned downloads.
- HLS proxies for cloud items (machine TBD — README open question 3).
- CloudSource; web app: projects, browse cloud folders, player, notes, approvals, share links.
- Sync of notes, ratings, labels, keywords between desktop catalog and cloud.
- Review emails in the Maiden email layout.
- Optional relay so web/phone can browse a signed-in desktop's drives (README question 2).

**Checks**
- Two people leave notes on the same version from web and desktop; both see both within 5 s.
- A share link with a password and expiry stops working after expiry.
- RLS: a user outside the project gets nothing from any Vault table (test with SQL).

---

## Phase 6 — Phone (iOS and Android)

**Build**
- Expo app with `packages/core`: sign in, projects, browse cloud folders, file rows with
  thumbnails, player (HLS), notes with timecode, drawing, rename, move, rate, label,
  metadata view, offline downloads, push notifications for new notes and approvals.
- EAS builds; TestFlight and Play internal testing.

**Checks**
- A note posted on the phone at a timecode shows on desktop at the same frame.
- Offline file plays in airplane mode.
- Every touch target at least 44 px; VoiceOver/TalkBack read every control.

---

## Progress

Update this list at the end of every session.

- 2026-11-26 — Plan, design canvas and this kit written. No code yet.
- 2026-11-26 — Named Maiden Vault (was the working name Maiden Library).
- 2026-12-01 — **Phase 0 done. Phase 1, slice 1 done (see the computer's drives).** Branch
  `phase-0-scaffold`.
  - **Phase 0 checks, all met:** `npm test` passes (6 test files: schemas, time, rename
    engine, helpers, volume parsing, folder listing); the desktop window opens titled
    "Maiden Vault" with the shell; the web app renders the same shell on `MockSource`.
    `npm run typecheck`, `npm run lint` and `npm run format:check` are clean.
  - **Built:** npm workspaces (`packages/core`, `packages/ui`, `apps/desktop`, `apps/web`,
    `apps/mobile` README); every schema in DATA_MODEL.md; rational time and timecode ported
    from Maiden; the rename engine with all eight listed test cases; tokens, Tailwind preset
    and AppShell; Electron main + sandboxed preload + typed IPC bridge parsed on both sides.
  - **Phase 1 slice 1:** drives listed with name, mount path, kind, total and free space;
    sidebar "This computer" with the usage bar; clicking a drive lists its top folder
    (names, kinds, sizes, no thumbnails); double-click or Enter opens a folder; breadcrumb,
    back and forward follow; listings page at 500 items with "Load more".
  - **Checked on a Windows 11 workstation with 9 drives** through `npm run smoke:desktop`
    (built files, strict CSP) and its `--dev` mode: all drives listed, USB drives marked
    external, a drive and a folder opened, Back returned, no console errors.
  - **Not checked yet:** the mount / eject check (plug in a USB drive → appears within 3 s;
    eject → gone, no crash) needs a person at the machine. macOS and Linux volume code has
    never run on those systems (marked VERIFY). Network drives weren't present to test.
  - **Changed from the plan** (docs updated to match): entry paths are relative to their
    volume; `entrySchema.size` is nullable; the journal action `delete` is `trash`; the
    Source interface gained `watchVolumes`; Windows drives are read with direct PowerShell
    CIM queries instead of `systeminformation` (measured: over 3 s and USB drives reported
    as internal); Maiden's seconds-based `fmtTimecode` and `exactRate` were not ported.
  - **Skipped for later Phase 1 slices:** image sequences as one clip; IMF/DCP packages;
    SQLite catalog and search; list view, sort control, filter chips; virtualised grid;
    favorites; reveal in Finder/Explorer; reading Windows hidden / system attributes;
    showing symlinks and junctions (left out and counted today); eject.
  - **Open:** Maiden's `package.json` isn't in `reference/`, so versions match the Stack
    table's majors only (`lucide-react` 1.85.0 is a guess). Electron 41 matches Maiden but
    is outside Electron's supported window (latest is 45); move both apps up together.
    Installers and signing (electron-builder) aren't set up.
- 2026-12-01 — After first use on the workstation, three changes (same branch):
  - **Fixed: cloud-synced folders were missing.** A Dropbox folder at the top of a drive
    didn't list. Windows marks Dropbox and OneDrive folders as "reparse points" and Node
    reports every reparse point as a link, which the lister skips. It now checks with
    `lstat` and only leaves out real symlinks and junctions.
  - **Favorites (Phase 1 "pin any folder") built:** right-click a folder → Pin to Favorites;
    it shows in the sidebar; right-click a favorite → Remove. Kept in `favorites.json` in
    the app's data folder on desktop and in browser storage on the web; a favorite on a
    drive that isn't connected shows as offline.
  - **Resizable panels:** drag the inner edge of the left or right panel (or focus it and
    use the arrow keys; double-click resets). Widths are remembered.
  - Checked by `npm run smoke:desktop`, which now right-clicks, pins, reads the saved file
    and drags a panel edge with real mouse events. 8 test files pass.
