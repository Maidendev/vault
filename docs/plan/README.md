# Maiden Vault — planning kit

**Name:** Maiden Vault (decided 26 Nov 2026).
**Owner:** Maiden Media Solutions Inc.
**Status:** Planned 26 Nov 2026. Nothing built yet. Phase 0 starts in the next session.

Maiden Vault is the companion app to **Maiden** (the flagship) and **MaidenPlayer**.
It's a media browser in the spirit of Adobe Bridge and a review tool in the spirit of
Frame.io:

- Browse **every drive and folder on the computer** (internal disks, RAIDs, USB shuttles,
  network shares), plus **Maiden Cloud** folders on the web.
- See **thumbnails**, scrub them, and **play** in a panel next to the grid.
- Read **metadata** for every file: codec, resolution, frame rate, timecode, colour, audio
  layout, and IMF/DCP package contents.
- **Organize:** projects with custom covers, collections, ratings, colour labels, keywords,
  batch rename, and auto-organize rules that propose moves for a person to approve.
- **Review:** frame-accurate notes, drawings on frames, versions, approvals.
- **QC:** every Maiden QC report stays attached to its file and project, with verdict badges
  on thumbnails.
- **Hand-off:** drag files out to any app, send them to Maiden, or export a playlist to
  MaidenPlayer.

It runs as a **desktop app** (macOS and Windows, Electron), a **website**, and a **phone app**
(iOS and Android).

## Design

The interactive design canvas: <https://claude.ai/artifact/Lnjm7n9obzHSTdsSVq1A19>
(private to you until you share it from its Share menu).

Six screens: Browser, Review, Projects, Batch rename + Auto-organize, phone file list, and
phone player. A copy of each screen's source is in [`design/`](design/) so Claude in
VS Code can read the exact layout and colours. [DESIGN.md](DESIGN.md) is the written spec.

## Files in this kit

| File | What it's for |
|---|---|
| [KICKOFF_PROMPT.md](KICKOFF_PROMPT.md) | **Paste this into Claude in VS Code to start building.** |
| [PRODUCT_SPEC.md](PRODUCT_SPEC.md) | What the app does, for whom, and what's in the first release. |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Repo layout, stack, how local, web and phone share one core. |
| [DATA_MODEL.md](DATA_MODEL.md) | The Zod schemas every module shares. |
| [DESIGN.md](DESIGN.md) | Tokens, layout and component spec, keyboard shortcuts. |
| [INTEGRATIONS.md](INTEGRATIONS.md) | How Vault talks to Maiden, MaidenPlayer and Maiden Cloud. |
| [BUILD_PHASES.md](BUILD_PHASES.md) | Phases 0 to 6, each with acceptance checks. |
| [../../CLAUDE.md](../../CLAUDE.md) | Project rules; Claude Code loads them automatically. |
| [design/](design/) | Source of the six design screens. |

## Opening it in VS Code

1. `git clone https://github.com/Maidendev/vault.git` and open the `vault` folder in VS Code.
2. Accept the recommended extensions (Claude Code, ESLint, Prettier, Tailwind).
3. Open Claude and paste the prompt from [KICKOFF_PROMPT.md](KICKOFF_PROMPT.md).

Everything Claude needs is in this repo: the plan, the design sources, the logos
(`assets/brand/`) and read-only copies of the Maiden and MaidenPlayer files the plan depends
on (`reference/`). The Maiden repo is only needed for the integration work in Phase 3 onward.

## Decisions already made (change them if you disagree)

| Decision | Choice | Why |
|---|---|---|
| Where it lives | This repo (`Maidendev/vault`), npm workspaces | Three apps share one core; keeps the flagship repo focused. |
| Desktop shell | Electron + React + Vite + TypeScript | Same as Maiden and MaidenPlayer; reuse ffmpeg, DCP and signing set-ups. |
| Web | The same React UI, built for the browser | One UI to design and test. |
| Phone | Expo (React Native) | One codebase for iOS and Android; shares the TypeScript core. |
| Local index | SQLite (`better-sqlite3`) in the desktop app | A drive can hold hundreds of thousands of files; JSON stores won't scale. This is a deliberate break from the flagship's JSON stores. |
| Accounts and cloud metadata | The same Supabase project as Maiden | One sign-in across Maiden apps. |
| Cloud files | Cloudflare R2, as Maiden uses today | Already wired in Maiden (`server/r2.ts`). |
| Ratings, labels, keywords on disk | XMP sidecars | Adobe Bridge and Premiere read the same fields, so ratings travel with the drive. |

## Open questions for you

1. **Is Vault its own download, or a plug-in inside Maiden?** The plan builds it as its
   own app that opens Maiden and MaidenPlayer. It could later be listed as an eighth plug-in.
2. **Web access to local drives.** The website shows Maiden Cloud. Seeing a computer's local
   drives from the web (or the phone) needs that computer's desktop app running as a relay.
   Planned for Phase 5; confirm it's wanted.
3. **Cloud playback proxies.** Web and phone need HLS proxies of cloud files. Which machine
   makes them: Maiden's server, Modal (the flagship already has `modal/`), or the desktop
   app before upload?
4. **Pricing / plans.** Not covered here.
