// Build and launch helpers shared by dev.mjs, build.mjs, start.mjs and smoke.mjs.
import { spawn } from "node:child_process";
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

/** One self-contained CommonJS file: dist/<name>/index.cjs. */
async function buildEntry(name, entry) {
  await build({
    configFile: false,
    root: appDir,
    logLevel: "warn",
    publicDir: false,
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
  await buildEntry("main", "src/main/index.ts");
  await buildEntry("preload", "src/preload/index.ts");
}

/** The window's page, with vite.config.ts. */
export async function buildRenderer() {
  await build({ root: appDir, logLevel: "warn" });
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
