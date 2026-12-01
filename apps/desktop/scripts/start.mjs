// npm run start:desktop — builds, then runs the app from the built files
// (strict CSP, vault-app:// protocol), the way a shipped build loads.
import { buildNode, buildRenderer, runElectron } from "./lib.mjs";

await buildNode();
await buildRenderer();
process.exit(await runElectron());
