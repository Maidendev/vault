import { normalizeRelPath, type Volume } from "@maiden-vault/core";
import path from "node:path";

/**
 * Which connected drive holds this absolute path, and where on it. Used when a
 * person picks a folder in the system's Open dialog. The most specific drive
 * wins (a USB drive mounted inside another one). Null when no drive holds it.
 * `platform` is a parameter so both path styles can be tested anywhere.
 */
export function locateAbsolutePath(
  volumes: readonly Volume[],
  absolute: string,
  platform: NodeJS.Platform = process.platform,
): { volumeId: string; path: string } | null {
  const p = platform === "win32" ? path.win32 : path.posix;
  const target = p.resolve(absolute);

  let best: { volumeId: string; path: string; depth: number } | null = null;
  for (const volume of volumes) {
    if (volume.kind === "cloud" || volume.kind === "relay") continue;
    const rel = p.relative(p.resolve(volume.mountPath), target);
    if (rel.startsWith("..") || p.isAbsolute(rel)) continue;
    const canonical = normalizeRelPath(rel);
    if (canonical === null) continue;
    const depth = canonical === "" ? 0 : canonical.split("/").length;
    // The drive that leaves the shortest remainder is the deepest mount.
    if (best === null || depth < best.depth) best = { volumeId: volume.id, path: canonical, depth };
  }
  return best && { volumeId: best.volumeId, path: best.path };
}
