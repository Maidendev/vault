# Maiden Vault — website

The same React UI as the desktop app (`@maiden-vault/ui`), built for the browser with Vite.

**Today it runs on sample data.** `src/main.tsx` plugs in `MockSource`: the drives and the
Day 03 folder from the design canvas. Nothing in it is real, and it isn't hosted anywhere.
The real website arrives in Phase 5 (`docs/plan/BUILD_PHASES.md`), when `CloudSource`,
sign-in and hosting are built.

| Command (from the repo root) | What it does |
|---|---|
| `npm run dev:web` | Dev server at <http://127.0.0.1:5174>. |
| `npm run build -w @maiden-vault/web` | Static build in `apps/web/dist`. |
| `npm run preview -w @maiden-vault/web` | Serves the build at <http://127.0.0.1:5175>. |
