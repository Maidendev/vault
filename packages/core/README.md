# @maiden-vault/core

Pure TypeScript shared by the desktop app, the website and the phone app. No Node, DOM,
React or Electron imports: ESLint and this package's `tsconfig.json` (no `DOM` lib, no Node
types) both enforce it.

| Folder / file | What's in it |
|---|---|
| `src/schemas/` | The Zod contracts from `docs/plan/DATA_MODEL.md`. Everything that crosses a process, network or disk boundary is parsed with these. `ipc.ts` is the desktop IPC contract. |
| `src/source.ts` | The `Source` interface the UI talks to, `SourceError`, and `BaseSource` (answers "notImplemented" for methods a later phase builds). |
| `src/time/` | Integer frames and rational rates, ported from Maiden's `shared/rational-time.ts`; typed-timecode parsing ported from `shared/timecode.ts`. |
| `src/rename/` | Batch-rename engine: template parser, name sanitiser, and `planRename`, which turns items + a rule into a plan. It never touches a disk. |
| `src/paths.ts` | Volume-relative paths (forward slashes, `""` = volume root). |
| `src/kinds.ts` | Kind from extension (Maiden's table plus documents), OS junk filter. |
| `src/media-types.ts`, `media-url.ts`, `byte-range.ts` | What the window can show as it is (content types, "may play natively"), the `vault-media://` addresses for pictures and files, and HTTP `Range` parsing for seekable video. |
| `src/layout.ts` | The panel layout: which edge each panel is docked to, dock sizes, hidden panels, and the moves between them. Parsed on the way back from storage. |
| `src/update.ts` | The update feed's schema, version comparison, and what a feed means for the running version. |
| `src/sort.ts` | Ordering and paging shared by every Source. |
| `src/format.ts` | File sizes for the UI. |

## Decisions worth knowing

- **Paths are relative to their volume.** An `EntryRef` is `{ sourceId, volumeId, path }`.
  The same file keeps the same ref when its drive comes back under another letter.
- **Rename counter** only advances for rows that get a new name.
- **Rename clashes** are case-insensitive unless told otherwise, and a row never takes a
  name another file in the batch has now, so a plan is safe to apply in any order.
- **Find and replace** runs on the rendered name (after the template), before case and
  spacing.
- **File sizes** use binary units (1 KB = 1024 bytes), matching Windows Explorer.

## Tests

`npm test` from the repo root runs every `*.test.ts` as a plain `tsx` script with
`node:assert`. No ffmpeg, network or paid APIs.
