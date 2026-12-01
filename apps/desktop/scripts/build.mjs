// npm run build -w @maiden-vault/desktop — builds dist/main, dist/preload and dist/renderer.
// (Installers come later, with electron-builder.)
import { buildNode, buildRenderer } from "./lib.mjs";

await buildNode();
await buildRenderer();
console.log("Built apps/desktop/dist");
