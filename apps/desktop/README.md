# Maiden Vault — desktop app

Electron. The main process is the "local agent" that reads this computer's drives; the
window shows `@maiden-vault/ui` with a `LocalSource` that talks to it over IPC.

## Run it

From the repo root:

| Command | What it does |
|---|---|
| `npm run dev:desktop` | The app with hot reload for the window's page. Changes under `src/main` or `src/preload` need a restart. |
| `npm run start:desktop` | Builds, then runs from the built files (strict CSP, `vault-app://` protocol), the way a shipped build loads. |
| `npm run smoke:desktop` | Builds, opens the real window, opens a drive and a folder, goes back, and prints what it saw. Screenshots land in `apps/desktop/out/smoke/`. Set `VAULT_SMOKE_VOLUME="(F:)"` to pick the drive. |

Installers (electron-builder, signing) aren't set up yet.

## Layout

| Path | Job |
|---|---|
| `src/main/index.ts` | App start-up: single instance, protocol, IPC, volume watching, the window. |
| `src/main/security.ts` | The `vault-app://` protocol that serves the built page, the Content-Security-Policy, navigation and permission lock-down. |
| `src/main/ipc.ts` | One handler per Source method. Checks the caller is the app's own page, parses the request, parses the reply, returns errors as data. |
| `src/main/volumes/` | Drives: `windows.ts` (PowerShell CIM queries), `posix.ts` (`systeminformation`), `parse.ts` (pure, tested), `service.ts` (cache + mount/eject watching). |
| `src/main/fs/list.ts` | Paged folder listing: junk hidden, folders first, name / kind / size / dates. Read-only. |
| `src/main/favorites.ts` | Pinned folders, saved as `favorites.json` in the app's own data folder (never on a media drive). |
| `src/main/smoke.ts` | The self-check behind `npm run smoke:desktop`. Never runs in a packaged app. |
| `src/preload/index.ts` | Exposes `window.vault` (four members) through `contextBridge`. Sandboxed; bundled into one file. |
| `src/renderer/` | Mounts the UI with `LocalSource`. |
| `src/shared/bridge.ts` | The type of `window.vault`. |

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no `<webview>`.
- The page can't navigate away from the app, open windows, or get any browser permission.
- Shipped CSP: `default-src 'none'; script-src 'self'; style-src 'self'; …` No inline
  script. Development relaxes it for Vite's hot reload only.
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
- No image-sequence or IMF/DCP detection, catalog, thumbnails or virtualised grid yet.
- Eject isn't offered.
