# Maiden Vault — product spec

## One line

The place a post team finds, watches, sorts and signs off its media — on the workstation,
in the browser and on the phone — wired straight into Maiden and MaidenPlayer.

## Who it's for

| Person | What they need from Vault |
|---|---|
| Assistant editor / DIT | Ingest cards, see every drive, rename and file dailies the same way every day. |
| Editor | Find the right take fast, see notes on it, drag it into Maiden. |
| Post supervisor / producer | Project status at a glance: what's delivered, what failed QC, who owes notes. |
| QC operator | QC reports attached to the right file and version; failures easy to find. |
| Director / client | Watch on a phone or browser, leave notes on a frame, approve a version. |

## Platforms

| | Desktop (macOS, Windows) | Website | Phone (iOS, Android) |
|---|---|---|---|
| Local drives and folders | Full access | Through a running desktop app (Phase 5) | Through a running desktop app (Phase 5) |
| Maiden Cloud folders | Yes | Yes | Yes |
| Thumbnails, hover scrub | Yes | Yes (cloud) | Thumbnails only |
| Player | Native + proxy, open in MaidenPlayer | HLS proxy | HLS proxy |
| Metadata | Full ffprobe + IMF/DCP | Stored summary | Stored summary |
| Rename, move, organize | Files on disk and cloud | Cloud | Cloud (rename, move, rate, label) |
| Notes, drawings, approvals | Yes | Yes | Yes |
| Batch rename, auto-organize | Yes | Cloud folders | No |
| Drag out to other apps | Yes | Download | Share sheet |
| Offline | Always | No | Downloaded files |

## Features

### 1. Browse (Bridge side)

- **Sidebar:** Favorites, This computer (every mounted volume with free space), Network
  shares, Maiden Cloud, Projects, Collections, Smart collections (QC failed, Needs review,
  Unrated, Added today).
- **Content area:** grid, list and filmstrip views; thumbnail size slider; sort by name,
  date, size, duration, rating, QC verdict; filter chips by kind; search inside a folder
  and across the whole index (names, metadata, notes, keywords).
- **Thumbnails:** a poster frame for video, a waveform for audio, the first cue for
  captions, the image for stills, a package badge for IMF/DCP. Hover to scrub through ten
  frames. Badges: codec, duration, QC verdict, rating, colour label, note count.
- **Image sequences** (DPX, EXR, TIFF) show as one clip, the way Maiden does.
- **Packages:** IMF and DCP folders show as one item with their CPLs, reels and tracks
  listed in the inspector.
- **Drag and drop:** drag files out to Finder/Explorer, Maiden, MaidenPlayer, Premiere,
  Resolve, Avid; drag files in to copy or link them.
- **Inspector:** player, Info, Notes, QC and Versions tabs.

### 2. Play

- Player in the inspector, and a full Review screen.
- Frame step, J/K/L shuttle, loop, in/out, timecode display (source TC, drop-frame aware),
  safe areas, caption overlay.
- Plays what Chromium can natively; everything else (ProRes on Windows, DNxHR, MXF, J2K)
  through a proxy or the stream decoder MaidenPlayer already has.
- **Open in MaidenPlayer** for full-fidelity playback, DCP with KDM, SDI output and loudness.

### 3. Metadata

- Everything ffprobe reports, laid out as MaidenPlayer's "Check It" inspector does: video,
  colour and HDR, audio layout, container, timecode, reel, camera.
- Editable fields: title, description, keywords, rating (0–5), colour label, scene, take,
  camera, custom fields per project.
- Ratings, labels and keywords are written to **XMP sidecars** so Bridge, Premiere and
  Resolve see them, and they survive a drive moving between machines.

### 4. Projects

- A project is a set of linked folders (local and cloud) plus its notes, QC reports,
  collections and settings. Compatible with Maiden's own projects
  (`shared/projects-schema.ts`): a Maiden project shows up in Vault and the other way round.
- **Project cover:** pick a frame from any clip, upload key art, or follow the latest
  approved version.
- Folder templates for new projects (`01_Edit`, `02_Dailies`, `03_Audio`, `04_GFX`,
  `05_Deliverables`, `06_QC` — editable).
- Status panel: deliverables per spec, QC verdicts, open notes, last activity.

### 5. Organize

- **Batch rename:** token template (`{project}`, `{date}`, `{reel}`, `{clip}`, `{camera}`,
  `{scene}`, `{take}`, `{version}`, `{counter:3}`, `{original}`), case and spacing options,
  find and replace with regex, live preview with clash detection, saved presets. Renames the
  file on disk or only the name shown in Vault. Every rename goes to an undo journal.
- **Auto-organize:** rules that watch a folder (e.g. Dailies Inbox) and propose where each
  file goes, from metadata (camera, shoot date, kind). A person approves the moves. Files
  the rules can't place stay put and are flagged.
- **Keep files connected:** Vault fingerprints files, so when one moves or a drive comes
  back under another letter it finds the file and proposes the relink.
- **Collections:** hand-picked sets that point at files without moving them.
- **Smart collections:** saved searches.

### 5a. Find by what is in a clip, collect, and scene folders (added 16 Dec 2026)

- **Indexing is switched on per folder** (decided 16 Dec 2026). Content search ships in
  every copy of Vault but does nothing until it is activated. Right-click a folder or a drive
  ▸ **Indexing** turns it on for that folder and everything in it, and Vault then keeps
  track of that folder only: new clips in it are indexed, removed ones are taken out. Nothing
  outside an indexed folder is ever sent, so the work and the bill stay with the project and
  never spread to the whole computer. The same menu shows the state (indexing, up to date,
  paused) and has Pause and Stop Indexing; an indexed folder carries a badge.
- Vault keeps a catalog of what is in an indexed folder (where each file is, its
  fingerprint) and sends a small copy of each clip to Twelve Labs. Before anything is sent it
  shows the number of clips, the hours, the size of what will be uploaded and what it will
  cost a month. See INTEGRATIONS.md section 4.
- **Search inside clips.** The search box gets a second mode beside "Names": type "red truck
  on a pier at night" or a line of dialogue, and get the clips that show or say it, best
  first, each with the moment it happens. Clicking a result plays from that moment.
- **Collect.** From any search (by name or by content) or any selection: **Collect into a
  folder…** names a new folder (the search words by default), lets the person choose where it
  goes, and copies (the default) or moves the files there. The list is shown first; the
  journal records it; it can be undone. A Collection (which points at files and moves
  nothing) is offered in the same dialog once collections exist.
- **Script and scene folders.** Attach a script (Fountain `.fountain`, Final Draft `.fdx`) to
  a folder. Vault reads its scenes and proposes one folder per scene
  (`014 INT. HARBOR OFFICE - NIGHT`; the name pattern can be changed). Then **Sort into scene
  folders** proposes a scene for each shot, with the reason beside it: the Scene field, a
  scene number in the file name (`Sc014_T03`, slate `14A-3`), what is said in the clip
  matched to the scene's dialogue, or a content-search match on what the scene describes.
  Shots with no evidence stay put and are listed. A person approves the moves.

### 6. Review (Frame.io side)

- Notes pinned to a frame (or a range), with drawings on the frame, replies, @mentions,
  resolve, and an "internal only" flag.
- Versions stacked under one item (v05, v06, v07), compare side by side, status per version
  (In review, Changes requested, Approved).
- Approve / request changes per version, by named reviewers.
- Share link to a review (web) with optional password and expiry.
- Notes export to CSV, to an EDL / marker file for Maiden and Avid, and to a PDF.

### 7. QC

- Every QC report Maiden makes is listed under the file it checked, with version history
  (report-0001, report-0002…), verdict and issue count.
- Issues show as markers on the review timeline, beside human notes.
- Badges on thumbnails and a "QC failed" smart collection.
- Actions: open the report, open in Maiden QC, re-run.

### 8. Hand-off

- **Send to Maiden:** add selected files to a Maiden project, or open them in a Maiden tool.
- **Export to MaidenPlayer:** write a `.maidenplaylist` from a selection or collection and
  open it in MaidenPlayer.
- **Upload to Maiden Cloud** with progress, resume, and checksum check.

## First release (MVP) — desktop only

Phases 0 to 4 in [BUILD_PHASES.md](BUILD_PHASES.md): browse every drive, thumbnails, player,
metadata, projects with covers, ratings and labels with XMP, batch rename, collections,
notes, QC reports from Maiden, Send to Maiden, export to MaidenPlayer.

Web, cloud and phone follow in Phases 5 and 6.

## Not in scope (for now)

- Editing, transcoding or delivery — that's Maiden.
- DAM features for marketing (rights, licensing) — maybe later via the Marketing plug-in.
- Camera RAW stills development.
- Replacing MaidenPlayer's pro playback (SDI, DCP decryption, loudness).
