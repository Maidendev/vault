# @maiden-vault/ui

React components shared by the desktop app and the website. **Components only talk to a
`Source`** (`@maiden-vault/core`): no `fs`, no Electron, no `fetch`. ESLint enforces it.

| Folder / file | What's in it |
|---|---|
| `src/tokens.css` | Maiden's dark theme as CSS variables (from `reference/maiden/index.css`, plus the Vault tokens in `docs/plan/DESIGN.md`). |
| `src/styles.css` | Tokens + Tailwind layers + base styles (13 px system type, focus ring, scrollbars). Apps import this once. |
| `tailwind.preset.js` | Tailwind preset that maps every colour, font and radius to a token. |
| `src/VaultApp.tsx` | The app: give it a `Source`. Holds browsing state (location, history, selection) and data fetching (TanStack Query). |
| `src/shell/` | `AppShell` (top bar over the `Workspace`), `Workspace` (the Files area with panels docked around it; drag, resize, hide), `Splitter`, `TopBar`, `Sidebar`, `VolumeRow`, `PreviewPanel` (player and picture), `DetailsPanel`, `ContextMenu`. |
| `src/browse/` | `Breadcrumb`, `EntryGrid` (virtualised grid and list), `Thumb`, `FilesToolbar` (size slider, panel toggles), `sizes.ts` (the slider's steps), `useBrowser` (back / forward history). |
| `src/host.ts` | `VaultHost`: what a desktop shell adds (menu bar commands and state, show in file manager, copy path). Optional; the website has none. |
| `src/storage.ts` | Remembered preferences (layout, thumbnail size) in browser storage, parsed on the way back in. |
| `src/mock/MockSource.ts` | Sample drives and folders from the design canvas, for the website until `CloudSource` exists. |
| `src/assets/` | Maiden logos, copied from `assets/brand/`. |

## What's real and what's a placeholder

- **Real:** drives in the sidebar with free space and usage bar; opening a drive; a
  virtualised grid or list (arrow keys, Home / End, Page Up / Down, Enter; the next page
  loads as the end comes into view); breadcrumb; back and forward; Details for the selected
  item.
- **Pictures and preview:** a card shows the file's picture when its Source has one
  (`Source.thumb`); the Preview panel shows images fitted (double-click for actual size) and
  plays video and audio through `Source.playable`: as they are when the window can decode them,
  otherwise through a proxy the Source makes (ProRes, DNxHR, MXF, HEVC, 10-bit H.264, AVI,
  AIFF…). While a proxy is made the panel shows "Preparing preview… 42.0%" and asks again every
  half second; if the window fails on a file it was told to play, it asks for a proxy.
- **Image sequences:** when a numbered still (DPX, EXR, TIFF, TGA, PNG, JPEG, JPEG 2000…) is
  selected and `Source.sequence` finds its neighbours, the panel shows the frame with a bar
  under it (`plate.[1001-1240].dpx`, frame count, frame rate, **Play sequence**). Frames carry
  no rate, so it's picked there (24 to start; 23.976 to 60, exact rationals). A Source without
  `sequence` (the mock, the web) just shows the frame.
- **Size slider:** far left is the list (names on one line each), far right is the biggest
  cards; Ctrl + scroll too. Cards fill each row, and the columns follow the area's width, down
  to one.
- **Dockable panels:** Locations, Preview and Details can be dragged by their header to the
  left, right, top or bottom edge (or moved from the "…" menu), resized, hidden and brought
  back from the toggles in the Files header. The layout rules are in
  `packages/core/src/layout.ts` (tested); `shell/Workspace.tsx` draws them.
- **Also real:** Favorites (right-click a folder → Pin to Favorites; right-click a favorite
  → Remove), kept by the `FavoritesStore` the app is given; right-click any item for Show in
  File Explorer and Copy Path when a `VaultHost` is given.
- **Right-click, drag and drop (with a `VaultHost`):** Open, Open with ▸ (apps listed by the
  host, then "Choose another program…"), Compress to “X.zip”, Show in File Explorer, Copy Path.
  The menu supports separators, disabled items and submenus. Cards drag out to other apps;
  files dropped on the Files area or a folder card are copied in after the host confirms.
  Without a host (the website) none of these appear.
- **Details:** for a video, audio file or image the panel asks the Source to `probe` it and
  shows everything inside, in sections like MaidenPlayer's File Information: Media (format,
  duration as timecode and frames, start timecode, reel, bitrate, created, written by),
  Video or Image (codec and profile, level, resolution, aspect ratios, frame rate, scan,
  pixel format, bit depth, chroma, alpha, colour, HDR, bitrate, GOP), one Audio section per
  track, and Subtitles. A field the file doesn't state is left out, not shown as a dash.
  A Source that can't look inside files (the website's samples) shows only the file facts.
- **Placeholder (disabled):** search, Batch rename, Review, the Notes and QC tabs, Maiden
  Cloud, Collections.

## Using it in an app

```ts
import "@maiden-vault/ui/styles.css";
import { VaultApp } from "@maiden-vault/ui";
```

The app's `tailwind.config.js` must load `@maiden-vault/ui/tailwind-preset` and include
`packages/ui/src` in `content`.
