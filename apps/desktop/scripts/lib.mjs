// Build and launch helpers shared by dev.mjs, build.mjs, start.mjs and smoke.mjs.
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import { builtinModules, createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

export const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// Left as require() calls: Electron, Node's own modules, and packages that
// must load from node_modules at run time.
const external = [
  "electron",
  "systeminformation",
  "ffmpeg-static",
  "electron-updater",
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
];

/**
 * Maiden's Twelve Labs key, from the environment (a GitHub secret in the release workflow).
 * It is never in git. Empty on a machine without it: content search is then off in that build.
 */
const contentKey = (process.env.TWELVE_LABS_API_KEY ?? "").trim();

/** One self-contained CommonJS file: dist/<name>/index.cjs. */
async function buildEntry(name, entry, define = {}) {
  await build({
    configFile: false,
    root: appDir,
    logLevel: "warn",
    publicDir: false,
    define,
    build: {
      outDir: `dist/${name}`,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      sourcemap: true,
      lib: { entry, formats: ["cjs"], fileName: () => "index.cjs" },
      rollupOptions: { external },
    },
  });
}

/**
 * The main process and the preload script. The preload is sandboxed, so it
 * can't require other files: everything it uses is bundled into its one file.
 */
export async function buildNode() {
  // The key goes into the main process's file and nowhere else (src/main/content/key.ts).
  await buildEntry("main", "src/main/index.ts", {
    __VAULT_TWELVE_LABS_KEY__: JSON.stringify(contentKey),
  });
  await buildEntry("preload", "src/preload/index.ts");
  await assertKeyOnlyInMain(["preload"]);
  console.log(`Content search: ${contentKey === "" ? "OFF (no TWELVE_LABS_API_KEY)" : "ON"}`);
}

/** The window's page, with vite.config.ts. */
export async function buildRenderer() {
  await build({ root: appDir, logLevel: "warn" });
  await assertKeyOnlyInMain(["renderer"]);
}

/** Every file under a folder. */
async function filesUnder(dir) {
  const out = [];
  for (const dirent of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, dirent.name);
    if (dirent.isDirectory()) out.push(...(await filesUnder(full)));
    else out.push(full);
  }
  return out;
}

/**
 * Stops the build if the key is anywhere the page could read it, or in a source map
 * (which would carry it beside the code). Says which file, never the key.
 */
async function assertKeyOnlyInMain(parts) {
  if (contentKey === "") return;
  const dist = path.join(appDir, "dist");
  const suspects = [path.join(dist, "main", "index.cjs.map")];
  for (const part of parts) suspects.push(...(await filesUnder(path.join(dist, part))));
  for (const file of suspects) {
    const body = await fs.readFile(file).catch(() => null);
    if (body !== null && body.includes(contentKey)) {
      throw new Error(
        `The Twelve Labs key was found in ${path.relative(appDir, file)}. It may only be in dist/main/index.cjs. Build stopped.`,
      );
    }
  }
}

/** Starts Electron on this app. Resolves with the exit code. */
export function runElectron(env = {}) {
  const electronBinary = require("electron");
  const childEnv = { ...process.env, ...env };
  // Set by some editors' terminals; it would make Electron run as plain Node.
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn(electronBinary, ["."], { cwd: appDir, env: childEnv, stdio: "inherit" });
  return new Promise((resolve) => child.on("exit", (code) => resolve(code ?? 0)));
}
