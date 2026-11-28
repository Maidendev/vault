# Reference copies (read-only)

Files copied from the Maiden and MaidenPlayer repos so this repo is self-contained. Don't
edit or import them: port what you need into `packages/` and keep these as the record of
where it came from. Refresh them from the source repos when those change.

| File | Source | Used for |
|---|---|---|
| `maiden/index.css` | `Maidendev/PokitEncoder-Desk` · `client/src/index.css` | Theme tokens (dark theme block). |
| `maiden/projects-schema.ts` | same · `shared/projects-schema.ts` | Maiden's project and asset model; Vault must stay compatible. |
| `maiden/rational-time.ts` | same · `shared/rational-time.ts` | Integer frames + rational rates; port to `packages/core/src/time/`. |
| `maiden/timecode.ts` | same · `shared/timecode.ts` | Timecode formatting and parsing, drop-frame. |
| `maidenplayer/playlists.js` | `Maidendev/pokit-player` · `src/playlists.js` | `.maidenplaylist` format that "Export to MaidenPlayer" writes. |

Copied on 28 Nov 2026 from Maiden commit `f0c7072` (branch `claude/fervent-feynman-h4zqkk`)
and MaidenPlayer commit `cab4fc5`.
