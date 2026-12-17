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

## 4. Twelve Labs (find clips by what is in them)

Added 16 Dec 2026. Facts below were read from Twelve Labs' own pages that day
(`docs.twelvelabs.io/v1.3`, `twelvelabs.io/pricing`, `/list-price`, `/legal/terms-of-use`,
`/security`). Their API and prices changed several times in 2026: read them again before
building each slice. Nothing here has been run against a real account yet.

### What it is, and what it is not

- Twelve Labs is a cloud service. **To index a clip, the clip is uploaded to them.** There is
  no local or on-premises version. Vault therefore never indexes anything a person hasn't
  chosen, and shows what will be sent before it sends it.
- Twelve Labs knows what is *inside* a clip. Knowing *where every file is* is Vault's own
  catalog (SQLite, Phase 1). The two are joined by the file's fingerprint, so a clip that is
  renamed or moved stays indexed and is never uploaded twice.

### Switched on per folder (decided 16 Dec 2026)

The Twelve Labs code ships in every version of Vault and stays idle until it is activated.
Right-click a folder or drive ▸ Indexing activates it for that folder and what is under it,
and only that. There is no "index this whole computer" switch.

**One shared index (decided 16 Dec 2026).** All of an account's indexed folders go into one
Twelve Labs index, so one search covers every indexed folder. Which folder a clip came from
is kept on Maiden's side (and in Vault's catalog), not by separate indexes. Stopping a
folder's indexing removes that folder's clips from the shared index one by one, so the
record of which clip belongs to which folder has to be exact. Read as one index per Maiden
account, not one for every customer together (to confirm): separate accounts' footage in
one index would rely on a filter alone to keep customers apart. **VERIFY** the limit on
indexes per Twelve Labs account, and that search can be narrowed to a set of clips, before
slice 5.

### How Vault uses it

| Step | Twelve Labs call | Notes |
|---|---|---|
| One shared index per account, made once | `POST /v1.3/indexes` `{index_name, models:[{model_name:"marengo3.0", model_options:["visual","audio"]}]}` | Marengo 3.0 is the only model that works with search. The model can't be changed later. |
| Make a small copy to send | none (bundled ffmpeg) | H.264 + AAC MP4, short side 360 px (640 × 360 for 16:9). Twelve Labs refuses anything under 360 × 360, shorter than 4 s, longer than 4 h, or with an aspect ratio beyond 2.4:1. The copy is removed from this computer after upload. Originals are never sent. |
| Upload | Up to 200 MB: `POST /v1.3/assets` (multipart form, `method=direct`). Larger: `POST /v1.3/assets/multipart-uploads`, chunks to presigned URLs, then report the ETags. | Send `user_metadata` with Vault's fingerprint (as a string). Set `enable_hls` and `enable_thumbnail` off: Vault plays the local file. VERIFY the HTTP verb for a chunk (the pages don't say; likely PUT). |
| Wait for the upload check | `GET /v1.3/assets/{asset_id}` until `ready` or `failed` | Checks are asynchronous since July 2026; a refused file reports its reason in `error`. |
| Index | `POST /v1.3/indexes/{index_id}/indexed-assets` `{asset_id}`; poll `GET …/indexed-assets/{id}` (`pending`, `queued`, `validating`, `indexing`, `ready`, `failed`) | Takes about 30 to 40% of the clip's length. |
| Search | `POST /v1.3/search` (multipart form): `index_id`, `query_text`, `search_options` (`visual`, `audio`, `transcription`), `group_by=video`, `page_limit` (50 at most) | Answers clips with `start` and `end` in seconds and a `rank` (1 is best). **There is no score or confidence**, so Vault shows order, not percentages. More pages: `GET /v1.3/search/{page_token}`, free. VERIFY that `video_id` in an answer is the indexed asset's id. |
| What is said in a clip | `GET /v1.3/assets/{asset_id}/transcription?include=sentences` | Used to match clips to a script's dialogue (below). |
| Remove | `DELETE /v1.3/assets/{asset_id}?force=true` | Also removes it from the index. Removing only the indexed copy leaves the file stored and billed. |

Auth is an `x-api-key` header. Errors are `{code, message}`; a 429 carries `Retry-After`.
Limits on a paid plan: 240 uploads a minute, 2.4k minutes of video indexed an hour, 12k
searches a day.

Seconds from Twelve Labs become frames once, in the adapter, using the file's own rate from
the probe (CLAUDE.md, "Time").

### As built (slice 5, 17 Dec 2026)

Sending is built in `apps/desktop/src/main/content/`. Search is slice 6. **No call has
reached the real Twelve Labs yet**: the code was checked against a pretend service with
the answer shapes above, so the first real upload is still a test to run by hand.

- **Nothing is sent without three steps:** a copy of Vault built with the key; Indexing
  switched on for the folder; the person opens Indexing ▸ Send Clips for Content Search…,
  reads the estimate (clips, footage, upload size, monthly cost, what is left out and why,
  what is sent and where) and presses Send. Clips added later need Send again.
- **What goes up:** the small copy only (H.264 + AAC, short side 360, about 0.5 Mbit/s,
  metadata stripped). The file is named after the clip's content key, so Twelve Labs is
  never told the person's file name. `enable_hls` and `enable_thumbnail` are off.
- **Limits in this slice:** video files only (no audio-only files, stills or image
  sequences). One upload per clip (`POST /assets`, 200 MB at most), so a clip longer than
  about 49 minutes is left out and says so. The multipart upload for longer clips is not
  built: the HTTP verb for a chunk is still unconfirmed.
- **One index per installation**, named `vault-<random id>`, made on the first send.
- **Never twice:** a clip is followed by its content key, so a renamed, moved or copied file
  is the same clip. This was checked in tests.
- **Removal:** when a full pass finds a clip's file gone from every indexed folder, its
  asset is deleted (`DELETE /assets/{id}?force=true`). Stop Indexing does the same for the
  whole folder, after asking. A failed clip's asset is deleted too, so nothing is stored for
  a clip that can't be searched.
- **When Twelve Labs says no:** a refused clip is marked failed with the reason in plain
  words. No internet, a 429 or a 5xx waits and tries again and is not held against the
  clip. A refused key (401/403) or a used-up allowance stops all sending with a note.
- **Still VERIFY against a real account:** the create-index answer (`_id`); the direct
  upload's field names; that a 409 means the index name is taken; the shape of an asset's
  `error`; whether indexing is billed apart from storage; spend limits and scoped keys.
- **Not confirmed by Maiden yet:** that the account is opted out of training, and that a
  spend limit is set. The estimate screen says nothing about training until this is known.

### Cost (new billing, since 15 Oct 2026)

| What | Price |
|---|---|
| Storage of what was uploaded | $0.065 per GB per month |
| Search | $4 per 1k searches (more pages of one search are free) |
| Indexing | No separate price is listed; it appears to be included with storage. VERIFY with Twelve Labs. |
| Free plan | 3 GB stored, 10 hours and 100 clips per index |
| Plus / Pro | $29 / $99 a month, 50 GB / 200 GB stored, 10k hours per index |

Because the price follows the size of what is uploaded, the small copy matters: at about
0.5 Mbit/s an hour of footage is about 225 MB, so 1k hours is about 225 GB and about $15 a
month. The same 1k hours as camera originals would be tens of TB. (Estimate; measure on real
footage in the first slice.)

### Privacy: decide before any footage is sent

- **Training.** The self-serve terms (updated 25 Aug 2026) let Twelve Labs train on uploaded
  content **unless the account opts out in its settings**. Enterprise terms forbid it. Vault's
  set-up screen must say this and link to the setting.
- **Certifications.** No TPN (Trusted Partner Network) listing was found, and their trust page
  couldn't be read by a script. Check `trust.twelvelabs.io` by hand before telling a studio
  customer their dailies can go there.
- **Where it is stored.** AWS, encrypted; no choice of region was found.
- **The stricter route:** Marengo 3.0 is also offered inside Amazon Bedrock (N. Virginia,
  Ireland, Seoul), where Twelve Labs says it never receives the content. Bedrock gives
  embeddings only, so Vault would keep the vectors and do the search itself. More work; the
  right answer for customers who can't send footage to a third party. Not planned for v1.

### Rules this feature follows

- **The key (decided 16 Dec 2026: Maiden-held).** Maiden Media Solutions Inc. holds one
  Twelve Labs key, and it lives only on Maiden's server. Customers need no Twelve Labs
  account. Vault never has the key: not in the installer, the page, a log or the journal.
  Vault signs in to Maiden, and Maiden's server makes the Twelve Labs calls (or hands back a
  short-lived upload address), counts each account's usage, and can refuse or cap it. This
  means slices 5 and 6 need that server piece first: sign-in, a small set of endpoints
  (estimate, start upload, index status, search, remove), and per-account metering. Nothing
  in Vault may call `api.twelvelabs.io` directly. The earlier plan (the person types their
  own key, kept in `safeStorage`) is dropped.
- **Everything local, no usage cap (decided 17 Dec 2026).** Sean: there is no hosted server;
  the server piece runs on the person's own computer, with no per-account cap or metering.
  Indexing happens only when the person right-clicks a folder or drive ▸ Indexing, and that
  is the only cost control. So no Supabase function, Worker or hosted service is planned,
  and the "counts each account's usage, and can refuse or cap it" part of the rule above is
  dropped. **Open conflict, not settled:** a Maiden-held key and a local-only server can't
  both hold. A key that reaches the customer's computer (in the installer, or fetched at
  sign-in) can be read out of it, and with no cap anyone who does so can run up the
  Twelve Labs bill. It also breaks the project rule "no service keys in any client bundle".
  **Settled 17 Dec 2026: (c), the key is built in.** Sean: the Maiden key comes preloaded
  in the installer; customers never enter one; a paid and a free version come later. Sean
  made this choice knowing the key can be read out of an installed copy. This replaces the
  "Vault never has the key" and "nothing in Vault may call `api.twelvelabs.io`" lines above:
  the main process now makes the Twelve Labs calls itself. How it is built in:
  - The key is never committed to git. The release workflow reads it from a GitHub secret
    (`TWELVE_LABS_API_KEY`) and writes it into the main-process build only. A build without
    the secret (a developer's machine, the self-check) has content search switched off.
  - Main process only: never in the preload, the page, IPC payloads, logs, the journal or
    the audit log.
  - Damage control, since there is no cap in Vault: set a spend alert and a hard limit on
    the Twelve Labs account itself (VERIFY what their dashboard offers); use a new key for
    each release so an abused one can be switched off without breaking the newest version;
    one shared index per installation, named from a random id made on first run, so
    customers' footage is not searchable by each other through Vault (anyone holding the
    raw key could still list every index: VERIFY whether Twelve Labs offers scoped keys).
  - Paid and free: a built-in key cannot tell a paid customer from a free one. When the
    paid version comes, the limit has to be checked somewhere the customer can't edit,
    which means a sign-in and a hosted check at that point. Until then every copy has the
    same access.
  The choices as they were put, for the record: (a) each customer enters their own
  Twelve Labs key, kept in `safeStorage`, and pays Twelve Labs directly (fully local, no
  server, the original plan); (b) a Maiden-held key behind one small hosted endpoint; or
  (c) a Maiden-held key shipped to the computer, accepting that it can be taken.
- **Terms (accepted for now, 16 Dec 2026).** Uploading small copies under Twelve Labs'
  current self-serve terms is accepted for now. Still to do before customers' footage goes
  up: opt the Maiden account out of training, and ask Twelve Labs about enterprise terms and
  a TPN assessment. The estimate screen still tells the person what is sent and where.
- **AI proposes, people approve.** A search only lists clips. Anything that moves or copies a
  file is a plan the person reads first.
- **Audit log.** Every call is written to `ai-audit.jsonl`: vendor, model, purpose, usage
  (seconds of video, bytes sent, searches), duration, a hash of the request. Never the search
  text, the key or a signed URL.
- **Network.** The main process makes the calls; the page's CSP doesn't change.

## 5. Operating systems

| Need | macOS | Windows |
|---|---|---|
| List volumes | `/Volumes`, `diskutil info -plist` | Drive letters, `Get-Volume` / `Get-PSDrive`, UNC shares |
| Mount events | Poll + `fs.watch('/Volumes')` | Poll (WM_DEVICECHANGE needs a native module — skip) |
| Eject | `diskutil eject` (argument array) | VERIFY a safe route; skip for v1 if unsure |
| Reveal in Finder/Explorer | `shell.showItemInFolder` | Same |
| Drag out | `webContents.startDrag({ files, icon })` | Same |
| Full Disk Access | Needed to read some folders; show a one-time explainer with a button to System Settings | n/a |
| Signing | Reuse Maiden's notarisation set-up (`desktop/scripts/build-mac.sh`) | Reuse Maiden's Windows signing notes |
