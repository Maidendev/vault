// npm run smoke:desktop — builds the app, opens the real window, opens a
// drive and a folder, goes back, and reports what it saw. Screenshots and
// result.json land in apps/desktop/out/smoke/.
//
//   VAULT_SMOKE_VOLUME="(F:)"  open the drive whose label contains this text
//   node scripts/smoke.mjs --dev   run against the Vite dev server instead
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { createServer } from "vite";
import { appDir, buildNode, buildRenderer, runElectron } from "./lib.mjs";

const outDir = path.join(appDir, "out", "smoke");
const dev = process.argv.includes("--dev");
await rm(outDir, { recursive: true, force: true });

await buildNode();
const env = { VAULT_SMOKE_OUT: outDir };
let server = null;
if (dev) {
  server = await createServer({ root: appDir, logLevel: "warn" });
  await server.listen();
  env.VAULT_DEV_URL = server.resolvedUrls?.local[0];
} else {
  await buildRenderer();
}

const code = await runElectron(env);
await server?.close();

let result;
try {
  result = JSON.parse(await readFile(path.join(outDir, "result.json"), "utf8"));
} catch {
  console.error("Smoke test wrote no result: the app didn't get as far as loading its page.");
  process.exit(1);
}

console.log(`\nSmoke test (${dev ? "dev server" : "built files"}): ${result.ok ? "PASS" : "FAIL"}`);
if (result.error) console.log(`  error: ${result.error}`);
console.log(`  window title:   ${result.title}`);
console.log(
  `  renderer boxed: require=${result.isolation.hasRequire} process=${result.isolation.hasProcess} bridge=[${result.isolation.bridgeKeys.join(", ")}]`,
);
console.log(`  drives (${result.volumes.length}):`);
for (const volume of result.volumesSettled.length ? result.volumesSettled : result.volumes) {
  console.log(`    ${volume}`);
}
console.log(`  opened drive:   ${result.openedVolume}`);
console.log(`  top folder:     ${result.rootSummary}`);
console.log(
  `  first items:    ${result.rootEntries
    .slice(0, 8)
    .map((e) => `${e.name} [${e.kind}]`)
    .join(", ")}`,
);
console.log(`  opened folder:  ${result.openedFolder} → breadcrumb "${result.breadcrumbInFolder}"`);
console.log(`  after Back:     "${result.breadcrumbAfterBack}"`);
console.log(`  right-click:    [${result.menuItems.join(", ")}]`);
console.log(`  favorites:      [${result.favorites.join(", ")}]`);
console.log(
  `  saved to disk:  ${result.favoritesOnDisk ? result.favoritesOnDisk.replace(/\s+/g, " ") : "no"}`,
);
console.log(
  `  panel resize:   ${result.resizeHandles} handles, locations panel ${result.sidebarWidths.join(" px → ")} px (start → keyboard → mouse drag)`,
);
console.log(`  console errors: ${result.consoleErrors.length}`);
for (const message of result.consoleErrors) console.log(`    ${message}`);
console.log(`  screenshots:    ${outDir}`);

process.exit(code === 0 && result.ok && result.consoleErrors.length === 0 ? 0 : 1);
