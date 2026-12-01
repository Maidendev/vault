// npm run dev:desktop — the app with hot reload for the window's page.
// Changes to src/main or src/preload need a restart.
import { createServer } from "vite";
import { appDir, buildNode, runElectron } from "./lib.mjs";

await buildNode();
const server = await createServer({ root: appDir });
await server.listen();
const url = server.resolvedUrls?.local[0];
if (!url) throw new Error("The Vite dev server didn't report a URL");
console.log(`Maiden Vault (dev) — page served from ${url}`);

const code = await runElectron({ VAULT_DEV_URL: url });
await server.close();
process.exit(code);
