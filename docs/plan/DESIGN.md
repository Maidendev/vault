# Maiden Vault — design spec

Canvas: <https://claude.ai/artifact/Lnjm7n9obzHSTdsSVq1A19> · Sources: [`design/`](design/)

Vault must look like it belongs to Maiden: same dark theme, same purple, same system
type, same logo. Layout borrows Bridge's panels (folders left, content centre, preview and
metadata right) and Frame.io's review screen (big player, notes beside it, markers on a
timeline).

## Tokens (copy from Maiden `client/src/index.css`, dark theme)

| Token | Value | Use |
|---|---|---|
| `--background` | `hsl(217 19% 9%)` | App background, content area |
| `--card` | `hsl(217 30% 11%)` | Top bar, inspector, cards |
| `--sidebar` | `hsl(217 24% 13%)` | Left sidebar |
| `--muted` / raised | `hsl(220 14% 16%)`–`hsl(220 14% 18%)` | Inputs, buttons, chips |
| `--border` | `hsl(220 14% 24%)` | Control borders |
| subtle border | `hsl(217 24% 16%)` | Panel dividers |
| `--foreground` | `hsl(240 5% 90%)` | Text |
| `--muted-foreground` | `hsl(220 9% 66%)` | Secondary text, labels |
| `--primary` | `hsl(258 90% 58%)` | Primary buttons, playhead progress |
| primary text on dark | `hsl(258 90% 78%)` | Links, active labels |
| selected fill | `hsl(258 42% 22–25%)` + text `hsl(258 100% 93%)` | Selected sidebar item, active chip |
| success | `hsl(160 84% 20%)` bg / `hsl(160 80% 80%)` text | QC Pass |
| warning | `hsl(43 80% 24%)` bg / `hsl(43 100% 82%)` text | QC Warn; note markers `hsl(43 96% 56–62%)` |
| error | `hsl(0 65% 30%)` bg / `hsl(0 100% 88%)` text | QC Fail |
| radius | 6 / 8 / 12 px | Controls / buttons and inputs / cards |

Type: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Ubuntu, sans-serif`, 13 px
base on desktop, 14 px on phone. Monospace for file names, paths and timecode:
`'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', monospace`.

Logo: `maiden-lockup.png` in the top bar (22 px tall) next to a "VAULT" tag;
`maiden-mark.png` alone where space is tight (review header, phone). Both are in `assets/brand/` with transparent backgrounds so the theme shows through
(lockup 1400 × 395 from MaidenPlayer, mark 192 × 192 from Maiden). Don't use the lockup in
Maiden's `supabase/pages/brand/`: it has a dark background baked in for emails.

A light theme exists in Maiden (`:root` in index.css). Ship dark first; keep every colour
a token so light can follow.

## Screens

### Browser (`design/Main.dc.html`)

- **Top bar:** logo + VAULT tag · back/forward · breadcrumb (volume icon › folders) ·
  search (names, notes, metadata) · Batch rename · Review. (There is no "Open in MaidenPlayer"
  button: double-click opens a file in its default app and "Open with" lists the others.)
- **Sidebar (232 px):** Favorites · This computer (each volume with free space and a usage
  bar; selected volume in the purple fill) · Maiden Cloud (sync state) · Collections and smart
  collections with counts.
- **Content:** folder title, item count, total size, linked project · filter chips (All,
  Video, Audio, Packages, Captions, QC failed) · sort · grid/list toggle · grid of cards
  (16:9 thumb with codec tag top-left, QC badge top-right, duration bottom-right; name in
  mono; stars, colour label dot, note count) · footer with selection count and thumbnail
  size slider.
- **Inspector (340 px):** 16:9 player with timecode and fps overlay · scrubber with note
  markers · transport (frame back, play, frame forward, loop) · file name · tabs Info /
  Notes / QC.
- At narrow widths the three panels stack: sidebar, content, inspector.

### Review (`design/Review.dc.html`)

- Header: project, item, version picker ("v07 of 7"), compare, status pill, reviewer
  avatars, Share review link, **Approve**.
- Player at the media's aspect ratio with timecode, HDR and fps tags, drawn annotations on
  the frame.
- Lanes under the player: Notes (dots, playhead), Maiden QC (coloured spans), Picture
  (shot thumbnails), Audio (waveform).
- Right panel: Notes / QC report / Versions. Clicking a note or QC issue seeks to it.
  Composer: note at current timecode, draw, range, "Internal only", Post.

### Projects (`design/Projects.dc.html`)

- Cards: cover (16:9), type tag, QC summary badge, "Change cover" · name, last activity ·
  file count and size · deliverables progress · linked folders · plug-in chips (QC, Edit,
  Audio, Localization, Restoration, Delivery, Marketing — the plug-ins the project uses).
- "New project" drop target.
- Cover picker: frames from the project's clips, or upload.

### Batch rename + Auto-organize (`design/Rename.dc.html`)

- Presets (Dailies, Scene and take, Numbered, Save as preset) · template field · token chips
  · Case, Spaces, Counter start, Find and replace · preview table (current → new, check
  status: OK, Clash · suffix added, No metadata · unchanged) · "Rename the files on disk"
  checkbox · **Rename N files**.
- Auto-organize panel: rule, proposed moves with checkboxes and reasons, unplaced files
  flagged, "Every move is logged and can be undone", **Approve N moves**.

### Phone (`design/MobileBrowse.dc.html`, `design/MobilePlayer.dc.html`)

- Project header with cover, name, counts and sync state; search; segmented Files / Notes /
  QC; breadcrumb; file rows (thumb with duration, mono name, codec and rating, QC badge,
  note count); bottom tabs Projects / Review / Offline / Account.
- Player: back, file name, project; 16:9 video with timecode and drawn notes; scrubber with
  markers; spec chips; actions Rename / Move / Offline / Share; Notes / Info / QC tabs;
  note composer pinned to the bottom at the current timecode.
- Touch targets at least 44 px.

## Components to build in `packages/ui`

AppShell · TopBar · Breadcrumb · SearchField · Sidebar + SidebarSection + VolumeRow ·
FilterChips · ViewToggle · ThumbGrid (virtualised) · ThumbCard · FileTable · Badge (codec,
QC, count) · Stars · LabelDot · Inspector · Player · Scrubber with markers · Transport ·
Tabs · MetaTable · NoteItem · NoteComposer · QcIssueRow · VersionRow · ProjectCard ·
CoverPicker · RenameDialog · PreviewTable · OrganizeReview · Toast · ConfirmDialog.

Reuse Maiden's shadcn-style primitives (`client/src/components/ui/`) where they fit.

## Keyboard (desktop)

| Key | Action |
|---|---|
| Space | Play / pause in the inspector |
| J / K / L | Shuttle back / stop / forward |
| ← / → | Previous / next frame (in player); previous / next item (in grid) |
| ↑ / ↓ | Move selection in grid/list |
| Enter | Open folder or Review |
| ⌘/Ctrl + 0–5 | Set rating |
| ⌘/Ctrl + 6–9 | Colour label (red, yellow, green, blue) |
| ⌘/Ctrl + Shift + R | Batch rename selection |
| ⌘/Ctrl + F | Search |
| ⌘/Ctrl + P | Open in MaidenPlayer |
| N | New note at the playhead |
| ⌘/Ctrl + Z | Undo last journal entry |

Bridge users expect ⌘0–5 for ratings; keep that.

## Accessibility

Real buttons and links everywhere, `aria-label` on icon-only buttons, visible focus ring
in primary purple, text contrast at least 4.5:1 (the token pairs above pass), QC state
shown by word ("QC Fail") not only colour.
