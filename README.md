# Maiden Vault

The companion app to **Maiden** and **MaidenPlayer**, by Maiden Media Solutions Inc.

Browse every drive on your computer and your Maiden Cloud folders, see thumbnails, play files
next to the grid, read full media metadata, organize projects with custom covers, batch
rename and auto-organize, keep Maiden QC reports attached to their files, and review with
frame-accurate notes. Desktop (macOS, Windows), web, and phone (iOS, Android).

**Status:** Phase 0 (scaffold) and the first slice of Phase 1 are built: the desktop app
lists this computer's drives and browses their folders. Thumbnails, the player, projects,
review, cloud, the hosted website and the phone app are still to come. Progress is logged at
the end of [`docs/plan/BUILD_PHASES.md`](docs/plan/BUILD_PHASES.md).

## Run it

Needs Node 22 or newer.

| Command | What it does |
|---|---|
| `npm install` | Once, after cloning. |
| `npm run dev:desktop` | The desktop app, with hot reload. |
| `npm run start:desktop` | The desktop app from built files, as a shipped build loads. |
| `npm run dev:web` | The website on sample data at <http://127.0.0.1:5174>. |
| `npm test` | Every `*.test.ts`. |
| `npm run typecheck` · `npm run lint` · `npm run format` | TypeScript, ESLint, Prettier. |
| `npm run smoke:desktop` | Opens the real app, clicks through a drive and a folder, reports what it saw. |

## Code

| Path | What it is |
|---|---|
| [`packages/core/`](packages/core/) | Pure TypeScript: schemas, time, rename engine, the `Source` interface. |
| [`packages/ui/`](packages/ui/) | React components shared by desktop and web. |
| [`apps/desktop/`](apps/desktop/) | Electron app. |
| [`apps/web/`](apps/web/) | Website (sample data until the cloud phase). |
| [`apps/mobile/`](apps/mobile/) | Placeholder for the phone app. |

## Continuing the build

Open this folder in VS Code, open Claude, and ask for the next slice in
[`docs/plan/BUILD_PHASES.md`](docs/plan/BUILD_PHASES.md). The original kickoff prompt is in
[`docs/plan/KICKOFF_PROMPT.md`](docs/plan/KICKOFF_PROMPT.md).

## What's in the repo

| Path | What it is |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | Project rules. Claude Code reads them on every session. |
| [`docs/plan/`](docs/plan/) | The plan: product spec, architecture, data model, design spec, integrations, build phases. |
| [`design/`](design/) | **The designs, ready to view:** open `design/index.html` in a browser. Clickable pages and PNGs of all six screens. |
| [`docs/plan/design/`](docs/plan/design/) | Source of the six design screens. |
| [`assets/brand/`](assets/brand/) | Maiden logos with transparent backgrounds. |
| [`reference/`](reference/) | Read-only copies of the Maiden and MaidenPlayer files the plan depends on. |

The interactive design canvas: <https://claude.ai/artifact/Lnjm7n9obzHSTdsSVq1A19>
(private to its owner until shared).
