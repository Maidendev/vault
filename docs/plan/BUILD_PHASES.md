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

## Phase 3A — Find by content, collect, scene folders (added 16 Dec 2026)

Asked for on 16 Dec 2026. Slices 1 and 2 need nothing else and can be built now. Slices 3 to
6 need the SQLite catalog and fingerprints (Phase 1 and Phase 3 items still open) and the
decisions listed under "Open" in Progress.

**Build, in this order**
1. Script reader and scene rules in `packages/core` (Fountain, Final Draft; folder names;
   scene from file name, Scene field, or dialogue).
2. Collect into a folder: from search results or a selection, a new folder in a place the
   person chooses, copy or move, plan → approve → journal → progress → undo.
3. Attach a script to a folder; scene-folder plan → approve → journal → create → undo;
   sort-into-scenes plan with reasons → approve → journal → move → undo.
4. Indexed folders and the catalog: right-click a folder or drive ▸ Indexing switches it on
   for that folder only (state, Pause, Stop Indexing, a badge); a background crawl of indexed
   folders and nothing else; fingerprints. (Phase 1's catalog and indexer, pulled forward and
   limited to indexed folders.)
5. Twelve Labs, called from the main process with Maiden's key built into the installer
   (decided 17 Dec 2026, see INTEGRATIONS.md section 4; no sign-in, server or metering): the
   key injected at release from a GitHub secret, content search off in a build without it;
   then the estimate screen (clips, hours, upload size, monthly
   cost, what is sent and where), the copy → upload → index queue, the audit log, removal
   when a file is taken out of the content folders.
6. "Inside clips" search mode with moments; play from the moment; content and transcript
   evidence feeding the scene sort.

**Checks**
- Tests (no network, fixtures only): script reading on Fountain and `.fdx` fixtures; folder
  names legal on Windows and macOS; scene matching; Twelve Labs answers parsed from saved
  JSON, including refusals (`video_resolution_too_low`, `too_many_requests`); seconds to
  frames at 23.976; the audit log never holds the search text or the key.
- Collect 200 search results into a new folder on another drive, then undo: nothing
  replaced, every copy gone to the trash, originals untouched.
- A 90-scene script makes 90 folders; run again makes none; undo removes only empty ones.
- A file renamed after indexing is still found by content and is not uploaded again.
- With no folder indexed, or with content search off, nothing leaves the computer (checked by a test
  that fails on any network call).
- On real footage: 20 clips indexed, five plain-language searches judged by a person; record
  the upload size per hour and the real cost in Progress.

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
- 2026-12-01 — Desktop UI pass (same branch; not committed yet). Desktop only; the website
  gets the shared UI but no menu bar.
  - **Thumbnails, and playing and viewing in the preview (pulls part of Phase 2 forward).**
    Video cards show a real frame, image cards show the picture. Video and audio play in the
    preview panel with seek and full screen; images show fitted, double-click for actual
    size. Served to the page by a `vault-media://` protocol (read-only; checks the drive,
    the path, "no links", and an allow-list of media kinds; HTTP Range so seeking works).
    Pictures come from the bundled `ffmpeg-static` (one frame, 150–450 ms each on this
    workstation), PNG and JPEG are shrunk in-process (20–56 ms), macOS also asks QuickLook.
    Cached in the app's data folder by path + size + modified time; four at a time; pictures
    nobody asked for in 30 days are deleted.
  - **Why ffmpeg and not the system:** Electron's `createThumbnailFromPath` failed for every
    video tried on Windows ("Failed to get thumbnail from local thumbnail cache reference").
    ffmpeg also covers what the system never will (ProRes, DNxHR, MXF, HEVC).
  - **Formats the preview can't play yet** (MXF, ProRes, DNxHR, AVI, WMV…, and any codec
    Chromium lacks) show their picture and a plain message; the proxy is still Phase 2.
  - **Size slider** in the Files header: far left is the list (file names, one line each,
    columns drop as the area narrows), far right is 500 px cards; Ctrl + scroll and
    View ▸ Larger / Smaller Thumbnails do the same. Remembered.
  - **Virtualised grid and list** (`@tanstack/react-virtual`): only the rows on screen exist;
    arrow keys, Home, End, Page Up and Down, Enter; next page loads as the end comes into view.
  - **Dockable panels.** Locations, Preview and Details are panels with a header you grab and
    drop on the left, right, top or bottom edge (drop zones light up; Esc cancels); the "…"
    menu does the same without dragging; X hides, and three toggles in the Files header (and
    View ▸ Panels, Ctrl+1/2/3) bring them back. Docks and the lines between stacked panels
    resize; View ▸ Panels ▸ Reset Layout restores the default. The layout is remembered and
    parsed on the way back in (a damaged one gives the default).
  - **Narrow windows:** the window can now go down to 340 px wide; the old "stack below
    1024 px" layout is gone. The Files area is never squeezed below 96 px, the docks give way
    first, and a squeezed Files area shows one column. The top bar drops its placeholder
    search and buttons in narrow windows.
  - **Menu bar** (native): File (Open Folder, Pin, Show in File Explorer, Copy Path, Exit),
    Edit, View (Refresh, thumbnail size, Thumbnails / List, Show Hidden Files, Panels,
    Full Screen, dev tools when unpackaged), Go (Back, Forward, Enclosing Folder), Window,
    Help (Check for Updates, About). Items grey out and tick from what's on screen.
  - **Check for Updates:** reads a small JSON feed over HTTPS, compares versions, offers the
    download page in the browser; never downloads or installs by itself. **No feed address is
    set**, so today the dialog says update checking isn't set up for this build.
    See `UPDATE_FEED_URL` in `apps/desktop/src/main/updater.ts`.
  - **Checked** by `npm run smoke:desktop` with `VAULT_SMOKE_OPEN` pointing at a folder of
    real footage on the workstation (all 18 video cards got a frame; a 59 s H.264 clip loaded,
    played in real time, seeked to the middle and went full screen; a JPEG previewed at its
    real size), a real-mouse drag of the preview under the files and back with Reset Layout,
    the list view, the 380 px window (one column), and the menu bar's contents. 13 test files
    pass (new: media URLs, byte ranges, layout, update versions, drive lookup, ffmpeg arguments).
  - **Independent security review, fixed the same day:** (1) a junction or symlink in the
    *middle* of a path could lead off the drive for pictures, files, listings, Show in File
    Explorer and Copy Path — all now go through `resolveRealInVolume` (real path must stay
    inside the drive; tested with a real junction); (2) ffmpeg runs with
    `-protocol_whitelist file,pipe` (checked against a playlist file: refused); (3) PNG and
    JPEG are only decoded in the app when their header says 40 megapixels or fewer, otherwise
    ffmpeg does it outside the app; (4) a request already cancelled never opens the file;
    (5) the update check refuses redirects, shares no cookies or cache, caps the feed size,
    and refuses `user:password@` addresses; (6) the menu rebuilds at most about ten times a
    second; (7) Windows names `CON`, `NUL.mp4`, trailing dots and spaces are refused.
    **Left open on purpose:** a file swapped for a link between the check and the read (needs
    write access to the drive); thumbnails of private images stay in the app's data folder for
    30 days after a drive is ejected; the update feed isn't signed, so consider pinning its
    host to a Maiden domain when the address is chosen.
  - **Changed from the plan:** `ThumbSize` is now `small | medium | large | preview` (160, 320,
    640 and 1,600 px); the old `list | grid | poster` were placeholders. `Inspector` became two
    panels, Preview and Details. `BaseSource.thumb` and `.playable` declare their parameters.
  - **Not done / open:** no ffprobe, hover-scrub, waveforms or audio artwork yet; HEVC plays
    only where Chromium has a decoder; a thumbnail asks the file for one frame, so a
    cloud-only placeholder (Dropbox "online only") would be downloaded to draw it — the
    workstation's Dropbox sync is off, but guard this before wide use. `ffmpeg-static` is a
    GPL build: shipping it inside a closed-source installer needs a licence decision (the plan
    already chose it, as MaidenPlayer bundles it). Sort, filter chips, search, and "Open in
    MaidenPlayer" are still placeholders. The Windows title-bar colour comes from the
    system accent, not the app.
- 2026-12-01 — Right-click actions, drag and drop, zip, and the first slice of the journal
  (same branch). Desktop only.
  - **Right-click on a file:** Open (its default app), **Open with ▸** (the apps registered for
    that file type, then "Choose another program…"), Compress to “name.zip”, Show in File
    Explorer / Reveal in Finder, Copy Path. On a folder: Open, Compress, Pin, Show, Copy Path.
    Double-click and Enter on a file now open it in its default app. The menu has real
    separators and submenus (hover, click or right arrow; Esc or left arrow closes one).
  - **Open with, Windows:** a fixed PowerShell script reads the registry the way Explorer's
    "Open with" does (this PC offers 8 apps for `.mp4`, 8 for `.txt`); long registered
    descriptions are cut to a menu-sized name; command interpreters (`cmd`, `powershell`,
    `wscript`…) are never offered. Store apps appear only through "Choose another program…",
    which is Windows' own chooser. **macOS:** lists apps through `NSWorkspace` (a fixed JXA
    script) and chooses with a file dialog. **Not run on a Mac or on Windows' own chooser yet.**
  - **Vault never launches programs.** `.exe`, `.bat`, `.ps1`, `.msi`, `.lnk`, `.app`, `.sh` and
    the like are shown but refused by Open and Open with, and only an app the main process
    listed for that file type is ever started (never a path from the page).
  - **Zip:** the menu label is the plan ("Compress to “Flatliners – 1990.zip”"). Made with
    what the OS has (`tar.exe` on Windows, `ditto` / `zip` on macOS): no new dependency. Built
    under a hidden temporary name and moved into place, never overwrites (a taken name becomes
    `_2`), the original is untouched. File ▸ Compress to Zip does the same for the selection.
  - **Drag in:** dropping files from Explorer or Finder onto the Files area (or onto a folder
    card) asks first, naming what will be copied, where, and any `_2` rename; then copies with
    progress. Never replaces anything, skips links, refuses a folder dropped into itself.
  - **Drag out:** drag any file or folder card to Explorer, Finder, Premiere, Resolve or
    MaidenPlayer as a real operating-system drag (`webContents.startDrag`). Dragging into
    Maiden works the same way **if Maiden accepts dropped files**, which is Maiden's side and
    wasn't checked; "Send to Maiden" (Phase 4) will use its paths API instead.
  - **Journal and undo (the first slice of the Phase 3 journal):** every zip and every drop-in
    is written to `journal.jsonl` as "planned" before it happens and "done" after. **File ▸
    Undo Last File Change** asks, then moves what was created to the Recycle Bin / Trash and
    leaves alone anything that changed since. Nothing is ever deleted. Schema: `create` action,
    `status`, and a nullable `from` (see DATA_MODEL.md).
  - **Checked:** 16 test files (new: file operations against a real temp folder with a real
    journal and the real `tar`, Open with parsing and a real registry query, names, programs);
    `npm run smoke:desktop` now right-clicks in a throwaway temp folder, opens the Open with
    submenu (real apps), makes a real zip through the menu, and checks a refused drop.
  - **Not checked:** an end-to-end drag out (a synthetic one freezes the app: the system's drag
    loop waits for a real mouse button) and a real drop from Explorer; both need a person.
    Multi-select (zip or drag several at once) isn't built: the Files area selects one item.
    Moving files between folders by dragging inside Vault isn't built. Progress for a zip is
    "Compressing…" without a percentage.
- 2026-12-01 — Installers (same branch). Desktop only.
  - **Added:** electron-builder 26.18.0 (named in ARCHITECTURE.md), `apps/desktop/electron-builder.yml`
    (appId `com.maidenmedia.vault`), `npm run dist:win` and `npm run dist:mac`, a placeholder icon,
    and `.github/workflows/desktop-installers.yml` (manual or `v*` tag; checks on Windows and
    macOS, then the Windows installer and the Mac apps). The packages Vite already bundles
    (react, zod, `@maiden-vault/*`) moved to devDependencies so only `ffmpeg-static` and
    `systeminformation` ship as node modules. The step-by-step certificate guide is
    `apps/desktop/INSTALLERS.md`.
  - **Mac Intel, Apple Silicon and universal from one machine:** `scripts/stage-ffmpeg.mjs`
    downloads both Mac ffmpeg builds (through ffmpeg-static's own installer) and
    `scripts/after-pack.mjs` puts the right one in each app before signing. Signing and
    notarization switch on by themselves when the `CSC_*` and `APPLE_*` secrets exist.
  - **Checked:** Windows installer builds (121 MB), contains only `dist/` and the two modules,
    `ffmpeg.exe` is unpacked and runs, the installer installs silently, the installed app starts,
    and the uninstaller removes it. **Mac, on GitHub's Mac machines (run on tag
    `v0.0.0-ci2`, since deleted):** Intel app and ffmpeg are x86_64, Apple Silicon are arm64,
    the universal app and its ffmpeg hold both; the universal app starts; all 16 test files pass
    on macOS and on Windows. Arm64 and universal come out ad-hoc signed, Intel unsigned (no
    certificate yet). Sizes: Windows 121 MB; Mac Intel 133 MB, Apple Silicon 121 MB, universal
    239 MB (`.dmg`). **Found by CI:** the "folder can't be copied into itself" check was
    defeated by aliased paths (a linked parent, macOS `/var`, Windows short names); fixed
    and tested.
  - **Not done / open:** nothing is signed (no Apple account or Windows certificate yet);
    the icon is a placeholder upscaled from the 192 px mark (needs a 1024 px master); no update
    feed; the licence decision on the GPL ffmpeg still blocks sharing installers outside the
    company; version is still `0.0.0`.
- 2026-12-01 — **Preview plays every format, and image sequences** (same branch; Phase 2
  "player" pulled forward for the desktop app). The preview used to say "can't be played yet"
  for ProRes, DNxHR, MXF and some HEVC.
  - **Built:** `Source.playable(ref, opts)` now asks the main process, which looks inside the
    file (ffmpeg's own description; the bundled build has no ffprobe) and either says "native"
    or makes a cached H.264 + AAC proxy with progress (`media/playback.ts`, `probe.ts`,
    `proxy-args.ts`). New `Source.sequence(ref)` finds the run of numbered frames around an
    image (`findSequenceRun` in core, `media/sequence.ts`). Selecting any frame of a DPX, EXR,
    TIFF, TGA, PNG, JPEG or JPEG 2000 sequence shows the frame with a bar: label, frame count,
    frame rate (23.976 to 60, exact rationals, 24 to start) and **Play sequence**, which plays
    the whole run. The panel shows "Preparing preview… 42.0%" while a proxy is made, falls back
    to a proxy if the window fails on a file, and says plainly when a file can't be read.
    `vault-media://proxy/<hash>` serves proxies by hash id only. HDR (PQ, HLG) is tone mapped;
    EXR is given the sRGB curve; RGB sources are converted with the Rec.709 matrix.
  - **Contracts:** `playbackPlanSchema` proxy gained `progress` and `error` (defaulted, so
    old payloads parse); `playOptionsSchema`, `sequenceInfoSchema`, IPC channels `playable` and
    `sequence`. Removed `mayPlayNatively` (the extension no longer decides).
  - **Checked:** `npm test` (19 files; new: sequence rules, ffmpeg-output parsing on real
    text, proxy arguments, proxy URLs), typecheck, lint, format. **Run for real** on the
    bundled ffmpeg 6.1.1: ProRes 422 HQ, DNxHR HQ MXF, HEVC, HEVC 10-bit PQ, H.264 4:2:2
    10-bit, AIFF, and DPX, TIFF and EXR sequences all converted to playable H.264 (1080p,
    2 to 3 s clips, 0.2 to 2.1 s each); native H.264 + AAC and WAV skip conversion; an
    unreadable file fails cleanly. **In the real app** (`npm run smoke:desktop` with
    `VAULT_SMOKE_PLAYBACK` and `VAULT_SMOKE_SEQUENCE`): ProRes, DNxHR and a 72-frame DPX
    sequence were selected, converted with progress shown, played in the panel and the clock
    advanced; no console errors.
  - **Not checked:** HDR tone mapping on real HDR footage (only on a synthetic PQ clip: it
    runs, the look is unjudged); real 4K, long or large-frame (4K DPX, EXR) material, so
    conversion times there are unmeasured; macOS and Linux (VERIFY: the Mac ffmpeg builds need
    `libx264`, `aac` and `zscale`); a sequence with gaps in the app (the rule is unit-tested).
  - **Not built:** sequences still list as separate files; collapsing one into a single item and
    acting on it as one (copy, trash, drag) is a later Phase 1 slice. Proxies are for looking:
    1280 px, first audio track only, no alpha, pixel aspect ratio not applied. The player has
    the browser's controls (no frame step, no timecode, no JKL) until the full player.
- 2026-12-01 — **In-app updates and release `0.1.0`** (same branch). Added `electron-updater`
  6.8.11 (you approved the new dependency). Help ▸ Check for Updates now reads the newest
  GitHub Release (`Maidendev/vault`, public); on Windows it downloads after you agree
  (progress on the taskbar and in the page, sha512-checked), then restarts into the new
  version. A Mac opens the release page until the app is signed (`IN_PLACE`). Version is
  `0.1.0`; builds run `--publish never`; the workflow's new `release` job publishes a GitHub
  Release (installers, `latest.yml`, `latest-mac.yml`) only for a `v*` tag, after checking the
  files' version equals the tag. `plainReleaseNotes` (tested) turns GitHub's HTML notes into
  the dialog text. Steps for the next release are in `apps/desktop/INSTALLERS.md`.
  - **Checked:** typecheck, lint, tests; the Windows installer builds locally (121 MB) with
    `latest.yml` and a blockmap, `app-update.yml` baked in, `electron-updater` inside the app,
    and the packaged app starts.
  - **Not checked until a second release exists:** a real in-place update (download, restart,
    new version running). The release's own files and the GitHub lookup are checked after
    publishing (see below). Mac in-place updates need signing and a Mac.
  - **Note:** the release is public, so the installers, including the GPL ffmpeg, are
    downloadable by anyone. The licence decision above is still open.
- 2026-12-02 — **Opens where it was left** (same branch). The window's size, place and
  maximized state are saved to `window-state.json` in the app's data folder
  (`main/window-state.ts`, Zod-checked, tested) and restored at launch, unless that place is no
  longer on a connected screen (an unplugged monitor), in which case it opens at the default.
  The open folder is remembered per source (`vault.location.<source>.v1`, browser storage in
  the page) and reopened at launch; if the folder is gone it falls back to that drive's top
  folder, and if the drive isn't connected it shows the start screen. Back and forward start
  fresh each run.
  - **Checked:** typecheck, lint, 20 test files (`window-state.test.ts` is new); the real app
    reloads inside `C:›adobeTemp` and reopens on it (new `restore` step in the self-check); the
    gone-folder fallback was seen when the self-check's own deleted scratch folder was the
    remembered one. Playback on the real `DEMO_FOOTAGE` files: 19 media files, 14 play as they
    are and 5 need a proxy; 4 of those converted in under 1 to 18 s (the ProRes 4444
    `VFX_019_000_plate.mov` plays in the app) and the 5th is the long HEVC file below.
  - **Not checked:** maximized restore and a missing second monitor in the real app (the
    checks are on the file and the on-screen test only).
  - **Known gap:** a feature-length file that needs converting (a 1.8 GB HEVC 1080p movie took
    over 4 minutes to reach 44.5%, so about 9 minutes in all) makes you wait for the whole
    conversion before it plays. Playing while it converts is the next fix.
  - **Reminder:** copies installed before `0.1.0` (version `0.0.0`) show the old "format can't
    be played" message and "Update checking isn't set up"; they can't update themselves.
    Install `0.1.0` once.
- 2026-12-02 — **Full file information in Details; no "Open in MaidenPlayer" button** (same
  branch). Released `0.1.1` first (opens where it was left). Then: the disabled "Open in
  MaidenPlayer" button is gone from the top bar (double-click opens a file and "Open with"
  lists the others; the disabled File-menu item is still there). `Source.probe` is built:
  `MediaInfo` (schemas/media.ts) is extended and the Details panel shows it in sections like
  MaidenPlayer's File Information: Media, Video (or Image), one Audio section per track,
  Subtitles. Read by `main/media/details.ts` from ffmpeg's own description (no ffprobe in the
  bundle), plus the H.264 / HEVC level (`trace_headers`) and the GOP (frame types of the first
  120 frames); labels live in `core/media-format.ts`. New channel `vault:probe`.
  - **Checked:** typecheck, lint, format, 22 test files (`details.test.ts` and
    `media-format.test.ts` are new; the first is on real ffmpeg output from three DEMO_FOOTAGE
    files, which found two real bugs: the `rgb48le` pixel format and ffmpeg's separate
    "SAR … DAR …" part). The real reader on DEMO_FOOTAGE: `Red One_AUDIO_STEM_TEST.mp4` gives
    level 4, 24 fps, 1920 × 800, 12:5, 4560 kb/s video, AAC LC 5.1, the same as MaidenPlayer;
    the ProRes 4444 XQ file gives 12-bit 4:4:4 with alpha, timecode `16:00:23:05` and its reel;
    the HEVC MKV gives level 4 and its 36 subtitle tracks. The real app shows the sections in the
    Details panel (self-check, `details panel:` lines); about 0.3 to 0.5 s per file.
  - **Not the same as MaidenPlayer:** its "B-frames: 2" is a reorder depth that ffmpeg's
    description doesn't give; the panel says whether a file is intra-only or Long-GOP, whether
    it uses B-frames, and the keyframe interval when two keyframes were seen in the first 120
    frames. Dolby Vision and HDR10+ are shown as plain HDR (PQ). Camera make and model are not
    read yet. Mac and a feature-length 4K file are not checked.
  - **Layout:** the panel is long now and scrolls inside its dock; drag the divider above it or
    hide Preview to see more at once.
- 2026-12-02 — **Select several items, grouped preview, search, folder tree, working Batch
  rename** (same branch; not committed yet). Asked for after first use: pick several clips and
  see them together like Adobe Bridge, right-click for batch rename and more, make search work,
  add carets to the left column, make Batch rename work, drop the Review button.
  - **Several items at once.** Click, Ctrl-click (Cmd on a Mac) to add or remove, Shift-click for
    a run, Shift + arrows, Ctrl+A, Escape to clear. The rules are `core/selection.ts` (tested).
    With two or more selected the Preview panel shows a grid, one player per item (pictures load
    at once, a clip converts or decodes only when its Play is pressed; first 24 shown), and the
    Details panel shows what they add up to. Dragging a selected item out drags all of them.
  - **Right-click on a selection** acts on all of it: Open N files (up to 10), Batch Rename,
    Compress N items to “X.zip” (items from one folder). A single item gets "Rename…". The
    Review button is gone; Batch rename in the top bar and F2 work on the selection.
  - **Batch rename works** (new channels `vault:planRename`, `vault:applyRename`). A dialog shows
    every old and new name before anything changes: a name pattern (`{original}`,
    `{counter:3}`), find and replace (plain or regular expression), letters, spaces, numbering.
    The plan comes from the existing, tested engine (`core/rename`); clashes are checked against
    the real folder and get a `_2` suffix, never an overwrite. Applying re-checks every row before
    the first change (names legal on Windows and Mac, nothing exists at the target, links refused,
    drive not read-only), writes the journal first, and **File ▸ Undo Last File Change** now puts
    renamed items back (leaving alone any that changed since). The renamed items stay selected.
  - **Search works** (`vault:search`, `main/fs/search.ts`). Type in the box (or Ctrl+F): names in
    the open folder and everything under it, every word must match, folders first. Never follows
    links, skips OS junk and dotfiles, stops at 1,000 matches or 10 s and says so; a newer search
    ends an older one. Results show their folder; double-click a folder to go to it. Works on the
    website's sample data too.
  - **Folder tree.** Every drive, favorite and folder in the left column has a caret that opens
    its subfolders (read one level at a time, folders only). The open folder is always shown and
    scrolled to; which branches are open is remembered.
  - **Checked:** typecheck, lint, format; 24 test files pass (`search.test.ts`, `selection.test.ts`
    new; `ops.test.ts` gains the rename cases: plan changes nothing, never overwrites, refuses bad
    names and stale plans, case-only rename, undo leaves changed files alone, read-only drive).
    The self-check drives the real window: Shift-click and Ctrl-click, the grouped preview, the
    group right-click menu, the rename dialog and the files renamed on disk, search into a
    subfolder and clearing it, the tree opening and navigating, no Review button, zero console
    errors. On DEMO_FOOTAGE (read-only) three videos selected gave three tiles and Play started a
    real player. It also found two bugs of mine, both fixed: a branch with over 500 folders hid the
    open folder (Temp has 4,630), and the right-click menu closed when the tree grew.
  - **Not built yet:** "Export" from the right-click menu (what it should do isn't decided: a
    copy to another folder, or a converted file); drag a box to select; renaming with metadata
    tokens (`{project}`, `{reel}`…: they are in the engine, but Vault has no metadata to fill
    them from yet); Copy Path for several items. Mac and Linux untested.
- 2026-12-04 — **Mac apps signed and notarized; release 0.1.4** (same branch). Added the five
  repository secrets (`MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `APPLE_API_KEY_P8`,
  `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) and ran the workflow.
  - **Found by the first runs, fixed:** a secret with a stray line break broke the `GITHUB_ENV`
    file ("Invalid format"); the workflow now strips whitespace from the certificate, Key ID and
    Issuer ID. A `.p8` pasted into the browser box failed notarization (`invalidPEMDocument`);
    uploading it from the file with `gh secret set` fixed it.
  - **Checked (GitHub's Mac machines, manual run 47431650063):** all three apps signed with
    Developer ID Application (team K4CS2B8K3U) and notarized; Intel app and ffmpeg x86_64,
    Apple Silicon arm64, universal both; the universal app starts. Windows and 24 test files pass.
  - **Not checked:** `spctl` and `stapler validate` on a browser-downloaded copy on a real Mac
    (VERIFY); Mac in-place update (`IN_PLACE` in `updater.ts` is still off for macOS, VERIFY).
  - **Open:** the certificate is under a personal team ("Sean Hart"), not Maiden Media
    Solutions Inc.; it expires 2/1/2027. Windows is still unsigned. The `.p12` password was
    typed into a chat: export again with a new one. Release published as `v0.1.4`.
- 2026-12-07 — **Copy, move and delete between drives, with progress; release 0.1.5** (same branch).
  - **Delete.** Delete key, right-click ▸ Delete, File ▸ Delete. A dialog lists what will go
    (Cancel is the default button), then the items are moved to the Recycle Bin / Trash. Vault
    still never erases a file itself (project rule); the Recycle Bin is the undo. Items inside
    a selected folder go with it; an item that is still in place afterwards is reported as
    refused, not as deleted.
  - **Copy / Cut / Paste.** Ctrl+C, Ctrl+X, Ctrl+V (Cmd on a Mac), right-click, and File menu;
    Paste goes into the open folder, or into a folder from its right-click menu. Cut and Copy
    only remember the choice. The footer shows what is waiting; a finished move empties it.
  - **Between drives.** Copy: every file under a free name (never replaces), size checked.
    Move on one drive: a rename, instant. Move to another drive: copy, check every file, and
    only then move the original to the Recycle Bin; if that fails both are kept and the copy is
    journaled as a copy. Checks free space first. Dialog before anything starts.
  - **Progress card** (like Explorer's): percent, bar, speed, current file, time remaining,
    items remaining with size; Pause, Resume, Cancel. Speed and time left come from the last
    6 s (`core/transfer.ts`, tested), updated four times a second over the new
    `vault:transferProgress` channel. Cancel moves the part-copy of the file in flight to the
    trash and keeps every finished item. One job at a time.
  - **Undo / journal.** Copy and same-drive move are undone as before. A delete or a move
    between drives can't be put back by Vault: File ▸ Undo says the originals are in the
    Recycle Bin and moves on to the change before it (the entry is marked handled).
  - **Checked:** typecheck, lint, 26 test files pass (`apps/desktop/tests/transfer.test.ts` and
    `packages/core/tests/transfer.test.ts` new: copy to another drive, never overwrites, undo,
    cross-drive move trashes the original, same-drive move and its undo, original that can't be
    trashed, pause then resume, pause then cancel leaves no part-file, one job at a time,
    refusals, delete with nested and missing items, declined dialogs, a drive with no trash).
    The self-check on the real window shows Cut, Copy and Delete in the file, folder and
    multi-select menus and the File menu, zero console errors.
  - **Not checked:** the native confirm dialogs and the progress card on a real transfer in the
    window (the self-check can't click a native dialog); a real multi-hundred-GB copy such as
    E: to H:; what `shell.trashItem` does on a network drive without a Recycle Bin, or for an
    item larger than the drive's Recycle Bin limit on Windows (VERIFY: Vault checks the item is
    gone afterwards, but a silent permanent delete by Windows would not be caught); Mac, Linux.
  - **Not built:** dragging items from one folder onto another inside the app (use Cut and
    Paste); a permanent "delete for good" (against the project rule, so not added without a
    decision); several transfers at once; resuming a cancelled copy.
- 2026-12-16 — **Phase 3A planned; slice 1 (script reader and scene rules) built** (same
  branch; not committed). Asked for: Twelve Labs search inside clips over chosen content
  folders, collecting search results into a new folder, and scene folders made from a script.
  - **Planned:** Phase 3A above; INTEGRATIONS.md section 4 (Twelve Labs calls, limits, prices
    and privacy terms as read on 16 Dec 2026); PRODUCT_SPEC.md 5a; DATA_MODEL.md "Scripts and
    scenes"; ARCHITECTURE.md modules `content` and `script`.
  - **Built (core only, nothing on screen yet):** `schemas/script.ts`; `script/parse.ts`
    (Fountain and Final Draft `.fdx` into scenes with number, heading, setting, location, time
    of day, summary, characters, dialogue); `script/scenes.ts` (folder names from a pattern,
    default `{number:3} {heading}`; the folder plan, which reuses folders that exist; scene
    from the Scene field, from a file name such as `Sc014_T03` or slate `14A-3`, or from what
    is said compared with the script's dialogue; the sort plan with a reason per row).
  - **Checked:** typecheck, lint, format; 27 test files pass (`script.test.ts` is new).
  - **Not checked:** a `.fdx` saved by Final Draft itself (the reader follows the published
    layout and a hand-made fixture; VERIFY); a real feature-length script; the dialogue
    matcher on real transcripts (its thresholds are a first guess).
  - **Not built:** everything on screen and on disk: collect into a folder (slice 2),
    attaching a script and making or filling scene folders (slice 3), the catalog (slice 4),
    all of Twelve Labs (slices 5 and 6). No call has been made to Twelve Labs.
  - **Open (decisions needed before slice 5):** (1) is it acceptable to upload small copies
    of footage to Twelve Labs, given the self-serve terms allow training unless the account
    opts out and no TPN listing was found; (2) whose key: the customer's own Twelve Labs key,
    or a Maiden-held key through Maiden's server; (3) PDF scripts need a PDF library (a new
    dependency); (4) whether indexing really costs nothing beyond storage (ask Twelve Labs).
- 2026-12-16 — **Phase 3A slice 2 built: Collect into a new folder** (same branch; not
  committed). Also decided the same day: content search ships in every version but is
  switched on per folder (right-click ▸ Indexing), never for the whole computer; written into
  PRODUCT_SPEC.md 5a, INTEGRATIONS.md section 4 and slice 4 above.
  - **Built:** right-click a file, a folder or a selection ▸ **Collect into a New Folder…**,
    and a **Collect all N matches…** button beside a search's results (it collects the
    selected ones when some are selected). A dialog asks the folder's name (the search words
    to start with), where it goes (the open folder, or Choose… for the system's folder
    picker; a folder outside every connected drive is refused), and copy (the default) or
    move, and lists the items. The main process then shows the usual confirmation with sizes
    and any `_2` names, and only after that makes the folder and runs the normal copy or move
    with the progress card. A folder name that is taken gets `_2`: nothing is merged into an
    existing folder. Up to 1k items.
  - **Journal and undo:** the new folder has its own `create` entry (fingerprint `dir`),
    written before it is made, then the copy or move as before. File ▸ Undo takes the copies
    or the move back first; a second Undo moves the folder to the Recycle Bin / Trash, but
    only while it is empty. A folder a person has since put things in is left alone.
  - **Contracts:** channels `vault:collect` and `vault:chooseFolder`; `collectRequestSchema`,
    `collectResponseSchema`, `chosenFolderSchema`; `VaultHost.collect` and `.chooseFolder`;
    `TransferOps.transfer` takes `{ newFolder }`; `planCopy` treats a destination that
    doesn't exist yet as empty.
  - **Checked:** typecheck, lint, format; 28 test files pass (`collect.test.ts` is new:
    declining makes nothing and journals nothing; three results from two folders with a
    shared name into a new folder on another drive; a taken name gets `_2`; undo in both
    steps; an occupied folder is kept; a same-drive move and its undo; eight bad names, a
    file as the destination, a folder into itself and a read-only drive are refused with
    nothing changed). `npm run smoke:desktop` passes with zero console errors and shows the
    menu item on a file, a folder and a selection.
  - **Not checked:** the dialog itself and the search button in the real window (the
    self-check doesn't open them yet); the system folder picker; a real collect of hundreds
    of large files between drives; Mac.
  - **Not built:** "Add to a Collection" (pointing at files without copying) in the same
    dialog: collections are Phase 3. A search result that is a folder is collected whole.
- 2026-12-16 — **Phase 3A slice 3 built: scene folders from a script, and sorting shots
  into them** (same branch; not committed). Two decisions the same day, written into
  INTEGRATIONS.md section 4 and slice 5 above: the Twelve Labs key is **Maiden-held**, on
  Maiden's server only, so Vault never has it and slices 5 and 6 need a Maiden sign-in and
  server endpoints first; and uploading small copies under Twelve Labs' current terms is
  accepted for now.
  - **Built, scene folders:** right-click a `.fountain` or `.fdx` file ▸ **Make Scene Folders
    from This Script…**. A dialog asks where the folders go (the script's own folder, or
    Choose…) and how they are named (a pattern, default `{number:3} {heading}`, with three
    ready-made ones), and lists one row per scene: new, already there, or can't be made and
    why. The list is the plan. **Create N folders** sends it back; the main process works it
    out again and refuses if the script or the folder changed in between. Only folders are
    made. Running it again makes none. The script is then attached to that folder.
  - **Built, sorting:** a folder with a script attached shows **Sort into scene folders…**
    in its header (it acts on the selected files when some are selected, and says so), and
    **Sort Files into Scene Folders…** and **Detach Script** on its right-click menu. The
    dialog lists each file, the scene folder it would move into, how sure Vault is (Sure,
    Likely, Guess) and the reason in words; guesses start unticked. Files with no scene are
    listed with why they stay. Only ticked rows move, each is checked against a fresh plan,
    nothing is replaced (a taken name gets `_2`), links and folders are left alone. For now
    the evidence is the file name (`Sc014_T03`, slate `14A-3`); the Scene field, transcripts
    and Twelve Labs feed the same plan in slices 4 to 6.
  - **Journal and undo:** one `create` entry for the folders and one `move` entry for the
    shots, each written before the change. File ▸ Undo puts the shots back; a second Undo
    moves the scene folders Vault made to the Recycle Bin / Trash, but only the ones still
    empty, and says how many were left alone.
  - **Contracts:** `scriptAttachmentSchema` and `scripts.json` (DATA_MODEL.md); six channels
    (`vault:scriptAttachments`, `detachScript`, `planSceneFolders`, `applySceneFolders`,
    `planSceneSort`, `applySceneSort`) with request and response schemas in `schemas/ipc.ts`;
    the same six on `VaultHost`; `ops/scenes.ts`; `SceneFoldersDialog.tsx` and
    `SceneSortDialog.tsx`.
  - **Checked:** typecheck, lint, format; 29 test files pass (`scenes.test.ts` is new: a
    non-script and a bad pattern are refused; planning makes nothing; a forged list and a
    list gone stale are refused with nothing made or journaled; a read-only drive is refused;
    two of three folders made when one exists; the attachment is saved and read back; a
    second run makes none; the sort plan with evidence and confidence; a move the plan didn't
    propose is refused; a taken name gets `_2` and the file already there is untouched; undo
    in both steps; an occupied folder and one Vault didn't make are kept; detach). `npm run
    smoke:desktop` passes with zero console errors and now drives both dialogs in the real
    window: two scene folders made from a script, two shots sorted, one camera-named file
    left where it was. That run found and fixed a fault: with the script itself selected, the
    sort button offered nothing.
  - **Not checked:** a `.fdx` saved by Final Draft itself (VERIFY, as in slice 1); a real
    feature-length script and a real day of camera files; the Choose… folder picker inside
    the scene dialog; undo from the menu in the real window; Mac.
  - **Not built:** PDF scripts (needs a PDF library: a dependency to ask about); sorting
    files that sit in subfolders (only loose files in the attached folder, or a selection);
    renaming scene folders when the script is renumbered; a badge on folders that have a
    script; the web app (desktop only).
  - **Decided afterwards (16 Dec 2026):** one shared index, not one per indexed folder
    (INTEGRATIONS.md section 4; read as one per Maiden account, to confirm).
  - **Open:** whether indexing costs nothing beyond storage (ask Twelve Labs); where Maiden's
    server piece for the Maiden-held key gets built, since it is outside this repo (options
    given to Sean 16 Dec 2026: Supabase edge functions, Maiden's hosted server, a Cloudflare
    Worker beside R2; no choice made yet).
- 2026-12-17 — **Decision recorded; checks run again; nothing built.** Sean: everything runs
  locally (no hosted server), there is no usage cap, and indexing starts only from
  right-click ▸ Indexing. Written into INTEGRATIONS.md section 4. The hosted options above
  are dropped, and so is per-account metering in slice 5.
  - **Checked:** `npm test` 29 of 29 test files pass; `npm run smoke:desktop` passes with
    zero console errors (first try hit a Dropbox lock on `dist/renderer/assets`; the retry
    ran clean).
  - **Open, blocks slices 5 and 6:** a Maiden-held key can't stay secret on a local-only
    server. Choices put to Sean: each customer's own Twelve Labs key; one small hosted
    endpoint for a Maiden-held key; or ship the key and accept it can be taken.
  - **Settled later the same day:** Sean chose the built-in key. The Maiden Twelve Labs key
    comes preloaded in the installer (injected at release from a GitHub secret, never in
    git, main process only); customers never enter one; a paid and a free version come
    later and will need a sign-in and a hosted check then. Details and damage control in
    INTEGRATIONS.md section 4. Slice 5 is no longer blocked: it calls Twelve Labs from the
    main process, with no Maiden sign-in, server endpoints or metering.
- 2026-12-17 — **Phase 3A slice 4, first part built: right-click ▸ Indexing** (same branch;
  not committed).
  - **Built:** right-click a folder (in the Files area or the tree) or a drive (drives had
    no right-click menu before) ▸ **Indexing** ▸ **Index This Folder** / **Index This
    Drive**. Once on, the submenu shows what the last pass found (clips, files, size) with
    **Pause Indexing** / **Resume Indexing** and **Stop Indexing**; a folder inside an
    indexed one shows "Indexed as part of …" and can't be switched separately; indexing a
    folder above indexed ones replaces them with one entry. Inside an indexed folder the
    header shows an **Indexed** / **Indexing…** / **Indexing paused** chip. Nothing is
    crawled until this is switched on, and then only that folder. A pass reads names and
    sizes with `lstat`: no file is opened, no link followed, nothing changed. Passes start
    again when the app opens.
  - **Contracts:** `schemas/indexing.ts` (`indexedFolderSchema`, `indexed.json`,
    `coveringIndex`); channels `vault:indexedFolders` and `vault:setIndexing`; the same two
    on `VaultHost`; `ops/indexing.ts`.
  - **Checked:** typecheck, lint, format; 30 of 30 test files pass (`indexing.test.ts` is
    new: nothing runs until asked; a missing folder and a file are refused; only the chosen
    folder is counted, hidden folders skipped; the drive is byte-for-byte unchanged after a
    pass; a nested folder is refused; pause keeps the last result and isn't crawled; the
    list survives a restart; indexing the drive takes over the folders inside; stop twice is
    harmless). `npm run smoke:desktop` passes with zero console errors and now switches
    Indexing on and off from a folder's right-click menu in the real window.
  - **Not checked:** a pass over a real drive with 100k+ files (time, and how the app feels
    meanwhile); the drive's right-click menu and the header chip in the real window (the
    self-check drives the folder menu only); Mac.
  - **Not built (rest of slice 4):** the SQLite catalog (`better-sqlite3`, a native module
    that has to be rebuilt for Electron and checked in both installers) with a row and a
    fingerprint per file; watching indexed folders for changes (a pass runs only when
    Indexing is switched on or the app opens); a badge on indexed folders in the grid and
    tree; a list of everything indexed in one place; the work limiter (pause on battery or
    during playback); the web app.
- 2026-12-17 — **Phase 3A slice 4, second part built: the catalog** (same branch; not
  committed).
  - **Built:** `catalog.db` in the app's data folder: a row per file in every indexed
    folder (path, name, kind, size, modified time, fingerprint) with a full-text index on
    names. Each indexing pass writes the files it finds; a pass that reaches the end drops
    the rows of files that are gone; Stop Indexing drops the folder's rows; Pause keeps
    them. A renamed file is recognised as the same file by its fingerprint.
  - **Changed from the plan:** `node:sqlite` (built into Node and Electron) instead of
    `better-sqlite3`. Checked working with FTS5 in Node 24.19 and Electron 41.10, so there
    is no new dependency and no native module to rebuild for the Windows and Mac
    installers. ARCHITECTURE.md is updated, with a VERIFY for Electron upgrades.
  - **Contracts:** `catalogEntrySchema` (`schemas/indexing.ts`); the `Catalog` interface in
    `main/catalog.ts`; layout in DATA_MODEL.md.
  - **Checked:** typecheck, lint, format; 31 of 31 test files pass. `catalog.test.ts` is
    new (counts by folder, with `Project` and `Projector` kept apart; name search by whole
    words and word starts; odd search text can't break the query; rename found by
    fingerprint and the old name gone; stop forgets one folder only; kept across a restart;
    a damaged file is replaced) and found a fault that is fixed: a pass number could be used
    twice after a restart, which would have left rows for deleted files. `indexing.test.ts`
    now also checks the catalog after real passes (only the chosen folder's files, hidden
    folders out, a rename on disk, stop clears it). `npm run smoke:desktop` passes with zero
    console errors and the app made `catalog.db`.
  - **Not checked:** speed and size on a real drive with 100k+ files (writes are on the
    main process, one folder at a time); the packaged installers (only the built files were
    run); Mac.
  - **Not built:** anything in the page that reads the catalog (search across all indexed
    folders is the natural first use); watching indexed folders for changes; `media`,
    `user_meta` and `collections` tables; moving `scripts.json` into the catalog; a stronger
    fingerprint than size and time.
  - **Next:** slice 5 (Twelve Labs from the main process with the
    built-in key). Slice 5 needs from Sean: the key added as the GitHub secret
    `TWELVE_LABS_API_KEY`, the account opted out of training, and a spend limit set on the
    Twelve Labs account.
- **17 Dec 2026, slice 5 (Twelve Labs, sending).** Sean added the key as the GitHub secret
  `TWELVE_LABS_API_KEY` (confirmed by name in the repo's secret list) and asked for the
  slice. Not committed.
  - **Built:** `apps/desktop/src/main/content/` (`key.ts`, `twelvelabs.ts`, `audit.ts`,
    `copy-args.ts`, `ffmpeg.ts`, `store.ts`, `service.ts`); the key written into the
    main-process build by `scripts/lib.mjs`, with a check that stops the build if the key is
    in the preload, the page or a source map; the release workflow hands the secret to the
    two build steps only; Indexing ▸ Send Clips for Content Search… with the estimate
    dialog (`ContentSendDialog.tsx`), Pause Sending, Resume Sending, Try Failed Clips
    Again, and a status line; Stop Indexing asks first when clips were sent, then removes
    them from Twelve Labs; removal when a clip's file is gone; `ai-audit.jsonl`;
    `content.db`. `catalog.ts` gained `under` and `has`.
  - **Contracts:** `schemas/content.ts` (Twelve Labs answers, audit line, status, estimate,
    stored rows); four channels in `schemas/ipc.ts`. Layout in DATA_MODEL.md; behaviour in
    INTEGRATIONS.md section 4, "As built".
  - **Checked:** typecheck, lint, format; 33 of 33 test files pass. New
    `apps/desktop/tests/content.test.ts` (pretend Twelve Labs, no network): off without the
    key; nothing called by indexing or by an estimate; send → ready; the name Twelve Labs
    gets is never the file's; the copy is removed after upload; a renamed file is not sent
    again; a clip is removed only when no copy of its file is left; a refusal
    (`video_resolution_too_low`) and a retry; a 429 and no internet recover and aren't held
    against the clip; pause; Stop Indexing asks and removes; the audit log has every call
    and never the key, a file name or an address. New `packages/core/tests/content.test.ts`.
    `npm run smoke:desktop` passes with zero console errors and now drives the menu item,
    the estimate (a real six-second clip, read and copied by the bundled ffmpeg) and Send
    against a pretend Twelve Labs, then Stop. A build with a made-up key had it in
    `dist/main/index.cjs` only (0 in the preload, the page and the source maps).
  - **Not checked:** any call to the real Twelve Labs (this computer has no key, by
    design); the release workflow with the secret; packaged installers; Mac; a folder with
    thousands of clips; HDR footage through the copy.
  - **Not built:** search (slice 6); uploads over 200 MB (clips over about 49 minutes are
    left out); audio-only files, stills and image sequences; the work limiter; sending new
    clips by themselves (the person presses Send again); a list of failed clips with
    their reasons in the page (the reasons are stored).
  - **Open:** Sean to confirm the Twelve Labs account is opted out of training and has a
    spend limit; the VERIFY list in INTEGRATIONS.md section 4; a first real run of 20 clips
    by hand, recording upload size per hour and cost here.
  - **Next:** slice 6 ("Inside clips" search with moments).
- 2026-12-17 — **Release 0.1.6** (same branch). Ships the 2026-12-16 work: collect, scene
  folders, indexed folders, the catalog, and sending clips to Twelve Labs (content search
  built into the installers by the `TWELVE_LABS_API_KEY` secret). Version bumped to 0.1.6 in
  `apps/desktop/package.json`; tagged `v0.1.6` so the workflow publishes the release and the
  update files that Check for Updates reads. The earlier manual run only built artifacts.
  - **Not checked:** an installed 0.1.5 offering 0.1.6 through Check for Updates (VERIFY).
