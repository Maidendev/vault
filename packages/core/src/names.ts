import { splitExt } from "./paths";

// Names for things Vault creates next to a person's files: copies and zip
// archives. Pure, so the rules are tested. Vault never overwrites: a name that
// is taken gets "_2", "_3"… (the same suffix the rename engine uses for clashes).

/** `name` if free, otherwise the first of "stem_2.ext", "stem_3.ext"… that `isTaken` doesn't claim. */
export function freeName(name: string, isTaken: (candidate: string) => boolean): string {
  if (!isTaken(name)) return name;
  const { stem, ext } = splitExt(name);
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${stem}_${n}${ext}`;
    if (!isTaken(candidate)) return candidate;
  }
  throw new Error("No free name was found");
}

export interface ZipSource {
  name: string;
  isFolder: boolean;
}

/**
 * The archive's name before any clash is resolved: "Flatliners – 1990.zip" for
 * one file, "Day 03.zip" for one folder, and the enclosing folder's name (or
 * "Archive") for several items.
 */
export function zipNameFor(sources: readonly ZipSource[], parentName: string): string {
  const only = sources.length === 1 ? sources[0] : undefined;
  if (only) return `${only.isFolder ? only.name : splitExt(only.name).stem}.zip`;
  return `${parentName === "" ? "Archive" : parentName}.zip`;
}
