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
