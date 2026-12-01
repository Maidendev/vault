// Paths inside a volume.
//
// An EntryRef's `path` is relative to its volume's mount point, uses forward
// slashes on every OS, has no leading or trailing slash, and is "" for the
// volume root. Keeping it relative is what lets a drive come back under
// another letter or mount point and still be the same files; it also means
// the desktop main process can refuse anything outside a known volume.
//
// A backslash is always a separator here. A file whose name holds a real
// backslash (legal on macOS and Linux, very rare) cannot be addressed and is
// skipped by the lister.

/** Either separator in, canonical form out. Null when the path tries to climb (`..`) or holds a NUL. */
export function normalizeRelPath(input: string): string | null {
  if (input.includes("\0")) return null;
  const parts: string[] = [];
  for (const part of input.split(/[\\/]+/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  return parts.join("/");
}

export function isCanonicalRelPath(path: string): boolean {
  return normalizeRelPath(path) === path;
}

/** True when `name` can be one segment of a canonical path. */
export function isSafeSegment(name: string): boolean {
  return name !== "" && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
}

export function joinRelPath(dir: string, name: string): string {
  return dir === "" ? name : `${dir}/${name}`;
}

/** The folder a path sits in; the root's parent is the root. */
export function parentRelPath(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? "" : path.slice(0, cut);
}

export function relPathSegments(path: string): string[] {
  return path === "" ? [] : path.split("/");
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * A file name split into stem and extension (the extension keeps its dot).
 * Dotfiles (".gitignore") and names whose last dot isn't followed by one to
 * eight letters or digits have no extension, as in Maiden's renamedAssetName.
 */
export function splitExt(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { stem: name, ext: "" };
  const ext = name.slice(dot);
  if (!/^\.[A-Za-z0-9]{1,8}$/.test(ext)) return { stem: name, ext: "" };
  return { stem: name.slice(0, dot), ext };
}
