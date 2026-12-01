# @maiden-vault/ui

React components shared by the desktop app and the website. **Components only talk to a
`Source`** (`@maiden-vault/core`): no `fs`, no Electron, no `fetch`. ESLint enforces it.

| Folder / file | What's in it |
|---|---|
| `src/tokens.css` | Maiden's dark theme as CSS variables (from `reference/maiden/index.css`, plus the Vault tokens in `docs/plan/DESIGN.md`). |
| `src/styles.css` | Tokens + Tailwind layers + base styles (13 px system type, focus ring, scrollbars). Apps import this once. |
| `tailwind.preset.js` | Tailwind preset that maps every colour, font and radius to a token. |
| `src/VaultApp.tsx` | The app: give it a `Source`. Holds browsing state (location, history, selection) and data fetching (TanStack Query). |
| `src/shell/` | `AppShell` (top bar, 232 px sidebar, content, 340 px inspector; stacks below 1024 px), `TopBar`, `Sidebar`, `VolumeRow`, `Inspector`. |
| `src/browse/` | `Breadcrumb`, `EntryGrid`, `useBrowser` (back / forward history). |
| `src/mock/MockSource.ts` | Sample drives and folders from the design canvas, for the website until `CloudSource` exists. |
| `src/assets/` | Maiden logos, copied from `assets/brand/`. |

## What's real and what's a placeholder (Phase 1, slice 1)

- **Real:** drives in the sidebar with free space and usage bar; opening a drive; the grid
  (name, kind, size); double-click or Enter to open a folder; breadcrumb; back and forward;
  the inspector's Info for the selected item; "Load more" past 500 items.
- **Also real:** Favorites (right-click a folder → Pin to Favorites; right-click a favorite
  → Remove), kept by the `FavoritesStore` the app is given; and resizable side panels (drag
  an inner edge, or focus it and use the arrow keys; double-click resets; widths are
  remembered in browser storage). See `shell/ContextMenu.tsx` and `shell/ResizeHandle.tsx`.
- **Placeholder (disabled):** search, Batch rename, Review, Open in MaidenPlayer, the Notes
  and QC tabs, Maiden Cloud, Collections. Thumbnails are kind icons.

## Using it in an app

```ts
import "@maiden-vault/ui/styles.css";
import { VaultApp } from "@maiden-vault/ui";
```

The app's `tailwind.config.js` must load `@maiden-vault/ui/tailwind-preset` and include
`packages/ui/src` in `content`.
