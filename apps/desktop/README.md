# Maiden Vault — desktop app

Electron. The main process is the "local agent" that reads this computer's drives; the
window shows `@maiden-vault/ui` with a `LocalSource` that talks to it over IPC.

## Run it

From the repo root:

| Command | What it does |
|---|---|
| `npm run dev:desktop` | The app with hot reload for the window's page. Changes under `src/main` or `src/preload` need a restart. |
| `npm run start:desktop` | Builds, then runs from the built files (strict CSP, `vault-app://` protocol), the way a shipped build loads. |
| `npm run smoke:desktop` | Builds, opens the real window, opens a drive and a folder, goes back, and prints what it saw. Screenshots land in `apps/desktop/out/smoke/`. Set `VAULT_SMOKE_VOLUME="(F:)"` to pick the drive, and `VAULT_SMOKE_OPEN="F:\Footage"` to also open a folder of media (read-only) and check thumbnails, video playback, image preview, the size slider, docking, a narrow window and the menu bar. |

Other switches for an unpackaged build: `VAULT_DEBUG_MEDIA=1` logs each picture the app
makes and how long it took; `VAULT_UPDATE_FEED=https://…` tries Check for Updates against a
test feed.

## Installers

| Command | What it does |
|---|---|
| `npm run dist:win` | Windows installer (`.exe`) in `apps/desktop/release/`. Built on Windows. |
| `npm run dist:mac` | Mac apps for Intel, Apple Silicon and universal (`.dmg` and `.zip`). Built on a Mac, or by the GitHub workflow `.github/workflows/desktop-installers.yml`. |
| `npm run pack -w @maiden-vault/desktop` | The unpacked app only (`release/win-unpacked`), quickest way to try a packaged build. |

Config is `electron-builder.yml` (appId `com.maidenmedia.vault`). Mac installers are signed and
notarized (Windows is not signed yet): **[INSTALLERS.md](INSTALLERS.md) walks through the Apple certificates,
notarization and the GitHub secrets, step by step.**

## Layout

| Path | Job |
|---|---|
| `src/main/index.ts` | App start-up: single instance, protocol, IPC, volume watching, the window. |
| `src/main/window.ts`, `src/main/window-state.ts` | The window. Its size, place and maximized state are saved to `window-state.json` in the app's data folder (Zod-checked, tested) and restored at launch unless that place is no longer on a connected screen. The self-check never saves. The open folder is remembered by the page itself (`packages/ui`). |
| `src/main/security.ts` | The `vault-app://` protocol that serves the built page, the Content-Security-Policy, navigation and permission lock-down. |
| `src/main/ipc.ts` | One handler per Source method. Checks the caller is the app's own page, parses the request, parses the reply, returns errors as data. |
| `src/main/volumes/` | Drives: `windows.ts` (PowerShell CIM queries), `posix.ts` (`systeminformation`), `parse.ts` (pure, tested), `service.ts` (cache + mount/eject watching). |
| `src/main/fs/list.ts` | Paged folder listing: junk hidden, folders first, name / kind / size / dates. Read-only. |
| `src/main/fs/locate.ts` | Which drive holds an absolute path (for File ▸ Open Folder). |
| `src/main/fs/search.ts` | Search by name: walks the open folder and everything under it, breadth first, in groups of eight folders. Every word of the search must be in the name. Never follows links, skips junk and dotfiles, stops at the match limit, 10 s or 100,000 folders (`truncated`), and ends early when a newer search starts. Read-only. Tested. |
| `src/main/media/protocol.ts` | The `vault-media://` protocol: files with byte ranges, cached pictures, and proxies (`vault-media://proxy/<40-hex>.mp4`, found by hash id only, never by a path from the page). Read-only. |
| `src/main/media/playback.ts` | How a file plays. Looks inside it (ffmpeg's own description, `probe.ts`) and says "native" when the window can decode it; otherwise makes a proxy: one ffmpeg job (two at a time, below normal priority) writes an H.264 + AAC MP4 to `proxies/` in the app's data folder, reports progress, and is stopped and its partial file removed when the page stops asking (20 s). Failures aren't retried for 30 s. Cache: 14 days, 8 GB cap, least recently used first. |
| `src/main/media/probe.ts` | Parses ffmpeg's file description into `{duration, video, audio}` (Zod-checked) and decides native or proxy: only 8-bit 4:2:0 H.264, VP8/9, AV1 with AAC, MP3, Opus, Vorbis or FLAC in MP4, MOV, WebM or MKV play as they are. Tested on real ffmpeg output. |
| `src/main/media/details.ts` | Everything inside a file for the Details panel (`probe`): parses ffmpeg's file description into `MediaInfo` (codec, profile, tag, aspect ratios, frame rate as an exact fraction, bit depth, chroma, alpha, colour, audio layout, subtitles, timecode, reel), then reads two things that description lacks: the H.264 / HEVC level (one frame's header, `trace_headers`) and the GOP (frame types of the first 120 frames, `showinfo`; intra-only codecs skip it). Output is Zod-checked; read once per file state. Tested on real ffmpeg output. |
| `src/main/media/proxy-args.ts` | The proxy's ffmpeg arguments: at most 1280 px on the long side (even sizes), Rec.709, stereo AAC, HDR (PQ, HLG) tone mapped to SDR, EXR given the sRGB curve, sequences read as `-framerate N/D -start_number S` patterns. Tested. |
| `src/main/media/sequence.ts` | Finds the other frames of a sequence from one frame (folder names only, via `findSequenceRun` in core) and fingerprints the run. Read-only. |
| `src/main/media/thumbnails.ts` | Makes and caches pictures: in-process for PNG / JPEG, QuickLook on macOS, otherwise ffmpeg. Four at a time. |
| `src/main/media/ffmpeg.ts` | The bundled ffmpeg: one frame as a JPEG. Argument arrays only; `posterArgs` is tested. |
| `src/main/ops/` | What Vault does to files on request, with no Electron imports so it's tested on a real folder: `index.ts` (open, Open with, zip, drop-in copy, batch rename, undo; every change is planned, confirmed or labelled, journaled first, never overwrites, never deletes), `copy.ts`, `compress.ts` (OS `tar` / `ditto` / `zip`), `openwith.ts` (registry on Windows, NSWorkspace on macOS), `journal.ts` (append-only `journal.jsonl`). Batch rename: `planRename` plans folder by folder with the engine in `core/rename`; `applyRename` re-checks every row (legal name, nothing at the target, no links, drive not read-only) before the first change, then renames in order; undo puts names back and leaves alone anything changed since. |
| `src/main/ops/transfer.ts` | Copy, move and delete (File ▸ Cut / Copy / Paste / Delete, right-click, Ctrl+X / C / V, Delete). The person confirms in a native dialog that lists the items, the size and how it will be done (Delete defaults to Cancel). **Copy:** every file under a free name (`_2`), size checked, originals untouched. **Move on one drive:** a rename, instant. **Move between drives:** copy, check every file's size, and only then move the original to the Recycle Bin / Trash; if the original can't be trashed both stay, and the copy is journaled as a copy. **Delete:** moved to the Recycle Bin / Trash, never erased; an item still in place afterwards counts as refused. Checks free space first, one job at a time, Pause / Resume / Cancel, progress four times a second (`vault:transferProgress`) with speed and time left from the last 6 s (`core/transfer.ts`). A cancelled or failed item's part-copy goes to the trash. Undo: copy and same-drive move are undone; a delete or a cross-drive move can't be taken back by Vault, so Undo says where the originals are (Recycle Bin) and moves on to the change before. |
| `src/main/menu.ts` | The native menu bar. Sends commands to the page; takes back what's on screen so items grey out and tick. |
| `src/main/updater.ts` | Help ▸ Check for Updates. Installed app: `electron-updater` reads `latest.yml` from the newest GitHub Release (`Maidendev/vault`); on Windows it downloads (sha512-checked), shows progress on the taskbar, and restarts into the new version; on a Mac it opens the release page until the app is signed. Unpackaged: a JSON feed named by `VAULT_UPDATE_FEED`. Manual only: nothing runs on its own. |
| `src/main/favorites.ts` | Pinned folders, saved as `favorites.json` in the app's own data folder (never on a media drive). |
| `electron-builder.yml`, `scripts/stage-ffmpeg.mjs`, `scripts/after-pack.mjs`, `resources/` | Installers: the builder config, the per-architecture Mac ffmpeg download and the hook that puts the right one in each app, and the app icon (`icon.png` for Windows, `icon-mac.png` for Mac). |
| `src/main/smoke.ts` | The self-check behind `npm run smoke:desktop`. Never runs in a packaged app. |
| `src/preload/index.ts` | Exposes `window.vault` (one method per Source call, plus menu, file and drag helpers) through `contextBridge`. Sandboxed; bundled into one file. |
| `src/renderer/` | Mounts the UI with `LocalSource` (files, pictures, playable addresses) and `LocalHost` (menu bar, file manager). |
| `src/shared/bridge.ts` | The type of `window.vault`. |

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no `<webview>`.
- The page can't navigate away from the app, open windows, or get any browser permission
  except full screen (the video player's button), and only for the app's own page.
- Shipped CSP: `default-src 'none'; script-src 'self'; style-src 'self'; …` No inline
  script. `img-src` and `media-src` also allow `vault-media:`. Development relaxes the
  policy for Vite's hot reload only.
- `vault-media://` never takes a file path: only a drive id and volume-relative segments,
  checked the same way as listings, and it refuses links, anything that isn't a plain file,
  and any kind that isn't video, audio or image. It is read-only.
- Open and Open with refuse programs, scripts, installers and shortcuts (`isProgramName` in
  core), launch only an app the main process listed for that file type, and pass the file as
  the program's only argument (no shell). A drop-in copy lists what it will do and asks first.
- ffmpeg is the bundled binary, run with an argument array (the input is passed as
  `file:<path>`), never through a shell.
- Check for Updates talks only to GitHub over HTTPS (or, unpackaged, the one feed address you
  set), sends nothing but the request, downloads only after the person agrees, checks the
  file's sha512 against `latest.yml`, and opens a release page only if its address is HTTPS.
- Paths from the page are volume-relative. The main process resolves them against a drive
  it listed itself and refuses anything that would land outside it.
- PowerShell is run by full path with fixed commands in an argument array; nothing from the
  page or the disk is ever put into a command.

## How drives are found

- **Windows:** one `Win32_LogicalDisk` query (about half a second) gives name, serial,
  size, free space and drive type. A second, slower query finds each disk's bus so USB hard
  drives show as external; it runs in the background, so a new USB drive can read as
  internal for a couple of seconds. The plan named `systeminformation` for this; measured on
  a 9-drive workstation it took over three seconds and reported USB drives as internal.
- **macOS / Linux:** `systeminformation` (`fsSize` + `blockDevices`). **Not yet run on a
  Mac or on Linux** — see VERIFY in `volumes/parse.ts` and `volumes/posix.ts`.
- **Mount and eject:** a cheap check once a second (which drive letters answer; the names
  in `/Volumes`; the Linux mount table) triggers the full query only when something changed.
  Free space is re-read every 30 seconds.

## Known gaps in this slice

- Symlinks and Windows junctions are left out of listings and counted as "couldn't be read".
  Cloud-synced folders (Dropbox, OneDrive) are ordinary folders and are listed, although
  Windows flags them the same way; `fs/list.ts` tells the two apart with `lstat`.
- Windows hidden / system attributes aren't read; only a list of known OS junk is hidden.
- Image sequences play from any frame (select it, **Play sequence**) but still list as
  separate files: collapsing a sequence into one item, and acting on it as one (copy, trash,
  drag), is a later Phase 1 slice. No IMF/DCP detection or catalog yet.
- Playback: a proxy is made once per file and cached, so the first play of a ProRes, DNxHR or
  HEVC file waits for the conversion (progress is shown; about real time or faster on the
  test machine for 1080p, slower for 4K and up). The proxy is for looking: 1280 px, first
  audio track only, mixed to stereo, no alpha, pixel aspect ratio not applied, no timecode
  burn-in. A sequence with a missing frame plays the continuous run that includes the
  selected frame. Dolby Vision plays its HDR10 base layer, tone mapped. HDR tone mapping
  needs ffmpeg's `zscale`; without it HDR plays but looks flat.
- Pictures: no ffprobe, hover-scrub or waveforms yet. A cloud-only placeholder (Dropbox
  "online only") would be downloaded to draw its picture or to make its proxy.
- **VERIFY on a Mac:** the proxy needs `libx264` and `aac` in the Mac ffmpeg builds that
  `stage-ffmpeg.mjs` downloads, and `zscale` for HDR. The Windows build has all three; the
  Mac builds haven't been run. If `libx264` is missing, previews fail with "This format
  couldn't be converted for preview."
- Electron's `createThumbnailFromPath` is not used on Windows: it failed for every video.
- `ffmpeg-static` is a GPL build; shipping it needs a licence decision before installers.
- Updates: Windows updates in place; a Mac can't until the app is signed and notarized
  (`IN_PLACE` in `src/main/updater.ts`), so it opens the release page. The release is public
  (the repo is), so the update files are too. Windows updates aren't signature-checked
  (no certificate yet), only hash-checked against the release's `latest.yml`.
- Eject isn't offered.
