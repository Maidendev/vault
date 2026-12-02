import {
  ffmpegFramePattern,
  findSequenceRun,
  frameFileName,
  sequenceLabel,
  type SequenceInfo,
  type SequenceRun,
} from "@maiden-vault/core";
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

// Finding the other frames of an image sequence, given one frame. Read-only: it
// lists the folder's file names and looks at the first and last frame, nothing more.

export interface FoundSequence {
  run: SequenceRun;
  /** Absolute path in ffmpeg's numbered form ("D:\\shots\\plate.%04d.dpx"). */
  pattern: string;
  /** Changes when the run's frames do (count, plus size and date of the first and last). */
  fingerprint: string;
}

/** A name in a folder listing counts if it's a real file; a link only if lstat says it isn't one (cloud-synced files). */
async function isPlainFile(dir: string, dirent: Dirent): Promise<boolean> {
  if (dirent.isFile()) return true;
  if (!dirent.isSymbolicLink()) return false;
  const real = await fs.lstat(path.join(dir, dirent.name)).catch(() => null);
  return real !== null && !real.isSymbolicLink() && real.isFile();
}

/** The sequence the frame at `absFile` belongs to, or null if it stands alone or can't be read. */
export async function findSequence(absFile: string): Promise<FoundSequence | null> {
  const dir = path.dirname(absFile);
  let dirents;
  try {
    dirents = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const names: string[] = [];
  for (const dirent of dirents) {
    if (await isPlainFile(dir, dirent)) names.push(dirent.name);
  }

  const run = findSequenceRun(path.basename(absFile), names);
  if (!run) return null;

  const frame = (n: number) => path.join(dir, frameFileName(run, n));
  const [first, last] = await Promise.all([
    fs.stat(frame(run.first)),
    fs.stat(frame(run.last)),
  ]).catch(() => [null, null] as const);
  if (!first || !last) return null;

  // A "%" in the folder's own path would be read as a number slot, so double it.
  const folder = dir.replaceAll("%", "%%");
  return {
    run,
    pattern: `${folder.endsWith(path.sep) ? folder : folder + path.sep}${ffmpegFramePattern(run)}`,
    fingerprint: `${run.count}:${first.size}:${Math.round(first.mtimeMs)}:${last.size}:${Math.round(last.mtimeMs)}`,
  };
}

/** What the page is told about a found sequence. */
export function sequenceInfoOf(found: FoundSequence): SequenceInfo {
  const { run } = found;
  return {
    label: sequenceLabel(run),
    first: run.first,
    last: run.last,
    count: run.count,
    gaps: run.gaps,
    format: run.suffix.slice(1).toLowerCase(),
  };
}
