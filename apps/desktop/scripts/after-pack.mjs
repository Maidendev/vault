// electron-builder afterPack hook. Runs once per architecture, after the app is
// laid out and before it is signed. On the Mac it swaps in the ffmpeg built for
// THAT architecture (staged by scripts/stage-ffmpeg.mjs). Without this, every Mac
// build would carry whichever ffmpeg the build machine happened to download, and a
// universal app would have an Intel-only ffmpeg on Apple Silicon.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// electron-builder's Arch enum: 0 ia32, 1 x64, 2 armv7l, 3 arm64, 4 universal.
const ARCH_NAMES = { 0: "ia32", 1: "x64", 2: "armv7l", 3: "arm64", 4: "universal" };

/** @param {import("app-builder-lib").AfterPackContext} context */
export default async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;
  const arch = ARCH_NAMES[context.arch];
  if (arch !== "x64" && arch !== "arm64") return; // "universal" is merged from these two

  const stagedDir = path.join(here, "..", "resources", "ffmpeg", `darwin-${arch}`);
  const staged = path.join(stagedDir, "ffmpeg");
  if (!fs.existsSync(staged)) {
    throw new Error(
      `No staged ffmpeg for darwin-${arch}. Run "npm run stage-ffmpeg -w @maiden-vault/desktop" first.`,
    );
  }
  const appName = `${context.packager.appInfo.productFilename}.app`;
  const unpacked = path.join(
    context.appOutDir,
    appName,
    "Contents",
    "Resources",
    "app.asar.unpacked",
    "node_modules",
    "ffmpeg-static",
  );
  fs.mkdirSync(unpacked, { recursive: true });
  fs.copyFileSync(staged, path.join(unpacked, "ffmpeg"));
  fs.chmodSync(path.join(unpacked, "ffmpeg"), 0o755);
  for (const extra of ["ffmpeg.LICENSE", "ffmpeg.README"]) {
    const from = path.join(stagedDir, extra);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(unpacked, extra));
  }
  console.log(`  • ffmpeg for ${arch} placed in ${appName}`);
}
