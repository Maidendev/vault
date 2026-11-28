# Design sources

Source of the six screens on the design canvas
(<https://claude.ai/artifact/Lnjm7n9obzHSTdsSVq1A19>). They're design-canvas files
(`.dc.html`), not app code: read them for layout, spacing, colours and copy, then build the
real components in `packages/ui`. Image URLs starting `/_blob/` only resolve on the canvas;
the logo files are `assets/brand/maiden-lockup.png` and `assets/brand/maiden-mark.png`
(both transparent). Thumbnails are colour placeholders for real frames.

| File | Screen |
|---|---|
| `Main.dc.html` | Browser (desktop and web) |
| `Review.dc.html` | Review: player, timecoded notes, QC lane, versions |
| `Projects.dc.html` | Projects with custom covers |
| `Rename.dc.html` | Batch rename and auto-organize |
| `MobileBrowse.dc.html` | Phone: project files |
| `MobilePlayer.dc.html` | Phone: player and notes |
