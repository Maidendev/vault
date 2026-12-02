// Downloads the Mac ffmpeg for BOTH Intel (x64) and Apple Silicon (arm64) into
// resources/ffmpeg/<platform>-<arch>/, so one Mac build machine can make the
// Intel, Apple Silicon and universal apps. scripts/after-pack.mjs then copies the
// right one into each app. It reuses ffmpeg-static's own installer (same release,
// same URL, same checks) and puts the machine's own binary back afterwards.
//
//   npm run stage-ffmpeg -w @maiden-vault/desktop
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const pkgDir = path.dirname(require.resolve("ffmpeg-static/package.json"));
const installer = path.join(pkgDir, "install.js");

const TARGETS = [
  { platform: "darwin", arch: "x64" },
  { platform: "darwin", arch: "arm64" },
];

/** Runs ffmpeg-static's installer as if on `platform`/`arch` (or this machine, when null). */
function install(platform, arch) {
  const env = { ...process.env };
  if (platform && arch) {
    env.npm_config_platform = platform;
    env.npm_config_arch = arch;
  } else {
    delete env.npm_config_platform;
    delete env.npm_config_arch;
  }
  const run = spawnSync(process.execPath, [installer], { cwd: pkgDir, env, stdio: "inherit" });
  if (run.status !== 0) throw new Error(`ffmpeg-static install failed for ${platform}-${arch}`);
}

const hostName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
const staged = [];

for (const { platform, arch } of TARGETS) {
  const exeName = platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
  // ffmpeg-static skips the download when the file exists, so clear it first.
  for (const name of [exeName, `${exeName}.README`, `${exeName}.LICENSE`]) {
    rmSync(path.join(pkgDir, name), { force: true });
  }
  install(platform, arch);
  const dest = path.join(appDir, "resources", "ffmpeg", `${platform}-${arch}`);
  mkdirSync(dest, { recursive: true });
  for (const name of [exeName, `${exeName}.README`, `${exeName}.LICENSE`]) {
    const from = path.join(pkgDir, name);
    if (existsSync(from)) copyFileSync(from, path.join(dest, name));
  }
  if (!existsSync(path.join(dest, exeName)))
    throw new Error(`No ffmpeg staged for ${platform}-${arch}`);
  staged.push(`${platform}-${arch}`);
  // Take the download out of node_modules again. Left there, a Windows build would
  // pack the Mac binary too (the asarUnpack pattern matches "ffmpeg*").
  for (const name of [exeName, `${exeName}.README`, `${exeName}.LICENSE`]) {
    rmSync(path.join(pkgDir, name), { force: true });
  }
}

// Put this machine's own binary back so local runs and tests are unaffected.
for (const name of [hostName, `${hostName}.README`, `${hostName}.LICENSE`]) {
  rmSync(path.join(pkgDir, name), { force: true });
}
install(null, null);

console.log(`Staged ffmpeg for ${staged.join(", ")}`);
