# Maiden Vault — phone app (placeholder)

Nothing is built here yet. The iOS and Android app is Phase 6 in
`docs/plan/BUILD_PHASES.md`, after the cloud and the website (Phase 5), because the phone
only browses Maiden Cloud.

The plan: Expo (React Native) with its own screens, importing `@maiden-vault/core` for the
schemas, timecode and Source contract. Designs: `docs/plan/design/MobileBrowse.dc.html` and
`MobilePlayer.dc.html`.

This folder has no `package.json` on purpose, so npm workspaces ignore it for now.
