# Project rules: Maiden Vault

- The app is **Maiden Vault**, a companion to **Maiden** and
  **MaidenPlayer**. The legal name is **Maiden Media Solutions Inc.** Never use the retired
  names Pokit, PokitEncoder, PokitQC, MaidenPost or "Maiden Technologies" in UI strings,
  emails or docs.
- The plan lives in `docs/plan/` (README, PRODUCT_SPEC, ARCHITECTURE, DATA_MODEL, DESIGN,
  INTEGRATIONS, BUILD_PHASES). Build one phase at a time, in order. Update the Progress
  section of `docs/plan/BUILD_PHASES.md` at the end of every session.
- Repo: npm workspaces. `packages/core` (pure TS, no Node or DOM imports), `packages/ui`
  (React, shared by desktop and web), `apps/desktop` (Electron), `apps/web` (Vite),
  `apps/mobile` (Expo).
- TypeScript strict. No `any` in new code. Match Maiden's versions for shared packages.
- **Contracts first:** anything crossing a module, process or network boundary is a Zod
  schema in `packages/core/src/schemas/`. Parse IPC payloads, HTTP bodies, files read from
  disk, ffprobe output and cloud rows.
- **The UI only talks to a `Source`.** No `fs`, no `fetch` to Maiden or the cloud from React
  components.
- **Users' files are sacred.** Nothing renames, moves, copies over or deletes a file without
  a plan the user has seen and approved. Every change is written to the journal before it
  happens and can be undone. Never delete; move to the OS trash.
- **Time:** integer frames plus a rational rate `{num, den}`. Convert seconds from ffprobe to
  frames once, in the probe adapter. Timecode display handles drop-frame.
- **ffmpeg / ffprobe:** argument arrays only, never shell strings; bundled binaries; crop and
  scale sizes even.
- **Spec values** (loudness targets, codecs, frame rates a distributor needs) come from
  Maiden, never hardcoded here. Vault shows Maiden's QC verdicts; it never computes one.
- **Electron security:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  strict CSP, every IPC handler validates its input.
- **Secrets:** no R2 or Supabase service keys in any client bundle. Presigned URLs come from
  the server.
- **AI features** (auto-tagging, search by description) follow Maiden's rules: AI proposes,
  people approve; log each call to an audit log (vendor, model, purpose, usage, duration,
  request hash — never the request, keys or signed URLs).
- **Design:** Maiden's dark tokens (`packages/ui/src/tokens.css`), system font stack, mono
  for names and timecode, lucide icons, no emoji. See `docs/plan/DESIGN.md`.
- **Numbers in UI and docs:** k, M, B, T suffixes; percentages with one decimal (10.2%);
  dollars with one decimal in the trillions and single-digit billions/millions ($2.6T,
  $8.7M), none for tens or hundreds ($20B, $200M). File sizes in KB, MB, GB, TB.
- **Tests:** plain `tsx` scripts with `node:assert`. Unit tests never call ffmpeg, the
  network or paid APIs; use fixtures. Run with `npm test`.
- When unsure about an OS API, Electron API, Expo API or an external spec (XMP, IMF, DCP),
  read the current docs. Don't guess; write VERIFY in the code and the plan.
- Ask before adding a dependency not named in `docs/plan/ARCHITECTURE.md`.
- Small commits. Update the module README when behaviour changes.
