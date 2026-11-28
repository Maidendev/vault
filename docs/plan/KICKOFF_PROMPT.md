# Kickoff prompt for Claude in VS Code

Open the `vault` folder in VS Code, open Claude, and paste everything inside the box below.
For later sessions, use the short "Continue" prompt at the bottom.

---

```text
We're starting Maiden Vault, the companion app to Maiden (our flagship post-production app)
and MaidenPlayer (our pro video player). Think Adobe Bridge meets Frame.io: browse every
drive and folder on the computer and Maiden Cloud folders, see thumbnails, play files in a
side panel, read metadata, organize with projects, collections, ratings, batch rename and
auto-organize, keep Maiden QC reports attached to files, review with frame-accurate notes,
and hand files to Maiden and MaidenPlayer. It ships as a desktop app (Electron, macOS +
Windows), a website, and a phone app (Expo, iOS + Android).

Everything you need is in this repo. Read these first, in this order, and don't skim:
  1. CLAUDE.md                     (project rules — they always apply)
  2. docs/plan/README.md           (decisions made, open questions)
  3. docs/plan/PRODUCT_SPEC.md     (features and the first release)
  4. docs/plan/ARCHITECTURE.md     (repo layout, stack, Source adapters, local agent)
  5. docs/plan/DATA_MODEL.md       (the Zod schemas)
  6. docs/plan/DESIGN.md           (tokens, layout, components) and docs/plan/design/*.dc.html
  7. docs/plan/INTEGRATIONS.md     (Maiden, MaidenPlayer, Maiden Cloud)
  8. docs/plan/BUILD_PHASES.md     (phases and acceptance checks)
  9. reference/README.md           (read-only copies of Maiden and MaidenPlayer files: theme
                                    tokens, project schema, rational time, timecode, playlists)

Today's job is Phase 0 and the first slice of Phase 1:

Phase 0 — scaffold
  a. npm workspaces exactly as ARCHITECTURE.md "Repo layout" says: packages/core,
     packages/ui, apps/desktop, apps/web. apps/mobile is a README placeholder for now.
  b. TypeScript strict everywhere, one tsconfig.base.json, ESLint + Prettier.
  c. packages/core: the schemas from DATA_MODEL.md; time helpers ported from
     reference/maiden/rational-time.ts and reference/maiden/timecode.ts; the rename template
     engine and its tests (BUILD_PHASES.md Phase 0 lists the cases). npm test runs every
     *.test.ts.
  d. packages/ui: tokens.css from the dark theme in reference/maiden/index.css (DESIGN.md
     "Tokens"), a Tailwind config that reads them, and the AppShell (top bar, left sidebar,
     content, inspector) with placeholder content. Logos from assets/brand/.
  e. apps/desktop: Electron main + preload + the packages/ui shell in a window titled
     "Maiden Vault". contextIsolation on, nodeIntegration off, sandbox on, a typed IPC bridge
     whose every payload is parsed with the core schemas.
  f. apps/web: Vite app rendering the same shell with a mock Source.

Phase 1, slice 1 — see the computer's drives
  g. Desktop main: list volumes (internal, external, network) with name, mount path, kind,
     total and free bytes; refresh when a drive is mounted or ejected. Expose it as the
     LocalSource.listVolumes() IPC call.
  h. Sidebar "This computer" shows them with the usage bar from the design.
  i. Clicking a volume lists its top folder in the grid (names, kinds, sizes; no thumbnails
     yet). Folders open on double-click; the breadcrumb follows.

Before writing code, reply with: (1) the file tree you'll create, (2) the exact dependency
list with versions, (3) anything in the plan you think is wrong or missing. Wait for my OK,
then build. At the end, run the tests and the desktop app, tell me plainly what works, what
doesn't and what you skipped, update the Progress section of BUILD_PHASES.md, and commit.
```

---

## Continue prompt (later sessions)

```text
Continue Maiden Vault. Read CLAUDE.md and docs/plan/BUILD_PHASES.md, check git log and the
"Progress" section at the bottom of BUILD_PHASES.md, then tell me which phase and step is
next and what you plan to do. Wait for my OK before building. When a step is done: run the
tests, update the Progress section, commit.
```
