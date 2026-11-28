# Maiden Vault — integrations

Vault owns browsing, organizing and review. It doesn't re-implement what Maiden and
MaidenPlayer already do; it hands work to them.

Items marked **VERIFY** were not confirmed in code during planning. Read the code before
relying on them.

## 1. Maiden (flagship, repo `PokitEncoder-Desk`)

### What exists today

- **Projects and assets:** `shared/projects-schema.ts` (Zod), stored in
  `localdata/projects.json` by `server/local-storage.ts`, served by `server/routes/projects.ts`:
  - `GET /api/projects`, `POST /api/projects`
  - `GET /api/projects/:id/assets`, `POST /api/projects/:id/scan`,
    `POST /api/projects/:id/assets/folder`, `POST /api/projects/:id/assets/paths`,
    `POST /api/projects/:id/assets/sequences`, `GET/POST /api/projects/:id/folders`
  - `GET /api/projects/assets/:assetId/{file,thumb,stream,preview,probe}`,
    `POST /api/projects/assets/:assetId/relink`
  - All behind `isAuthenticated`.
- **QC reports:** immutable snapshots `report-0001`, `report-0002`… per asset
  (`server/qc/qc-reports.ts`), read with
  `GET /api/qc/assets/:assetId/reports/:version` (`server/routes/qc-data.ts`, `requireQcAuth`).
- **Server:** Express on `PORT` (default 5000) in `server/index.ts`. The desktop app starts it
  from `desktop/src/main.ts`. **VERIFY** which port the desktop build uses and how a second
  local app should authenticate to it.

### What Vault does with it

| Vault feature | Maiden call | Notes |
|---|---|---|
| Show Maiden projects in Vault | `GET /api/projects`, `GET /api/projects/:id/assets` | Map `projectAssetSchema` → Vault `entrySchema` by `filePath`. Keep `maidenProjectId` on the Vault project. |
| Send to Maiden | `POST /api/projects/:id/assets/paths` (files), `.../assets/folder` (folders), `.../assets/sequences` | Vault sends paths; Maiden links in place, nothing copied. |
| QC badges and reports | `GET /api/qc/assets/:assetId/reports/:version` | Vault never computes a verdict; it shows Maiden's. **VERIFY** how to list an asset's report versions (index endpoint) and how a Maiden QC asset id maps to a file path. |
| Open in a Maiden tool | Deep link | **To build:** Maiden has no URL scheme today. Add `maiden://open?project=<id>&asset=<id>&tool=qc|edit|deliver` in `desktop/src/main.ts` (single-instance lock + `open-url` / `second-instance`). |
| Relink | `POST /api/projects/assets/:assetId/relink` | When Vault's fingerprint finds a moved file that Maiden also tracks, offer to fix both. |

### Option: share one local service

Long term, Maiden and Vault could share one local "media agent" (catalog, thumbnails,
proxies). Not for v1: Vault ships its own agent; revisit once both are stable.

## 2. MaidenPlayer (repo `maidendev/pokit-player`)

### What exists today

- Opens a media file or DCP folder passed on the command line (`getFileFromArgs` in
  `src/main.js`) or via macOS `open-file`.
- Registers the `maidenplayer://` protocol (`app.setAsDefaultProtocolClient('maidenplayer')`),
  but **no `open-url` handler was found** — the scheme doesn't do anything yet.
- Playlists are `.maidenplaylist` JSON files in `Documents/MaidenPlayer Playlists`
  (`src/playlists.js`), format in [DATA_MODEL.md](DATA_MODEL.md). The player reads every file
  in that folder.

### What Vault does with it

| Vault feature | How | Player change needed |
|---|---|---|
| Open in MaidenPlayer (one file) | Launch the player with the path as an argument (macOS: `open -a MaidenPlayer <path>`; Windows: the exe with the path). | None. |
| Export to MaidenPlayer (selection or collection) | Write `<name>.maidenplaylist` into `Documents/MaidenPlayer Playlists`, then open the player. | Small: open a `.maidenplaylist` passed on the command line and show it in the Playlists panel. |
| Open at a timecode | `maidenplayer://open?path=<urlencoded>&tc=01:00:12:08` | Small: an `open-url` / `second-instance` handler that parses the URL with an allow-list and seeks. |
| Notes round-trip | Later: MaidenPlayer "picture notes" exported as Vault notes. | Agree a JSON format first. |

Make the two player changes in the `pokit-player` repo as their own small PRs.

## 3. Maiden Cloud

- **Auth:** Supabase, same project as Maiden (`supabase/`), including the user approval
  flow (`supabase/functions/approve-user`). Vault signs in with the same account.
- **Files:** Cloudflare R2 through `@aws-sdk/client-s3` (`server/r2.ts` in Maiden). Clients
  never hold R2 keys; an edge function or Maiden's server returns presigned URLs.
- **Emails** (share invites, review requests, approvals) use the Maiden layout: `emailHtml`
  in `server/email.ts` and `supabase/functions/_shared/email.ts`, kept in step.
- **New tables** listed in ARCHITECTURE.md "Cloud". Write them as migrations after
  `0019_support_tickets.sql` with RLS from day one.

## 4. Operating systems

| Need | macOS | Windows |
|---|---|---|
| List volumes | `/Volumes`, `diskutil info -plist` | Drive letters, `Get-Volume` / `Get-PSDrive`, UNC shares |
| Mount events | Poll + `fs.watch('/Volumes')` | Poll (WM_DEVICECHANGE needs a native module — skip) |
| Eject | `diskutil eject` (argument array) | VERIFY a safe route; skip for v1 if unsure |
| Reveal in Finder/Explorer | `shell.showItemInFolder` | Same |
| Drag out | `webContents.startDrag({ files, icon })` | Same |
| Full Disk Access | Needed to read some folders; show a one-time explainer with a button to System Settings | n/a |
| Signing | Reuse Maiden's notarisation set-up (`desktop/scripts/build-mac.sh`) | Reuse Maiden's Windows signing notes |
