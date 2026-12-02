import { splitExt } from "./paths";

// Image sequences: a folder of numbered stills (plate.1001.dpx, plate.1002.dpx…)
// that plays as one clip. Pure name handling, no disk: the caller supplies the
// names found beside the selected frame.
//
// The last run of digits before the extension is the frame number; the text
// before it is the prefix. A number with a leading zero is fixed width ("0001");
// one without is plain ("7", "1001").

/** Still-image formats that can be frames. Everything here decodes in the bundled ffmpeg. */
export const FRAME_EXTENSIONS: ReadonlySet<string> = new Set([
  "dpx",
  "exr",
  "tif",
  "tiff",
  "tga",
  "png",
  "jpg",
  "jpeg",
  "jp2",
  "j2k",
  "bmp",
  "sgi",
  "ppm",
]);

/** Frame numbers longer than this aren't frame numbers (a date, a hash). */
const MAX_DIGITS = 8;

export interface FrameName {
  /** Everything before the frame number, e.g. "plate.". */
  prefix: string;
  /** The frame number exactly as written, e.g. "0007". */
  digits: string;
  number: number;
  /** The extension with its dot, as written, e.g. ".dpx". */
  suffix: string;
}

// The digit run is taken whole (\d+) and measured afterwards, so a 14-digit date
// is refused rather than having its last 8 digits mistaken for a frame number.
const FRAME_NAME = /^(.*?)(\d+)(\.[A-Za-z0-9]{1,8})$/;

/** Splits "plate.0007.dpx" into its parts; null if the name doesn't end in a number and an extension. */
export function parseFrameName(name: string): FrameName | null {
  const found = FRAME_NAME.exec(name);
  if (!found) return null;
  const [, prefix = "", digits = "", suffix = ""] = found;
  if (digits.length > MAX_DIGITS) return null;
  return { prefix, digits, number: Number.parseInt(digits, 10), suffix };
}

/** Could this file be one frame of a sequence? (Right extension and a frame number.) */
export function isFrameName(name: string): boolean {
  return (
    parseFrameName(name) !== null && FRAME_EXTENSIONS.has(splitExt(name).ext.slice(1).toLowerCase())
  );
}

/** A run of consecutive frames that includes the selected one. */
export interface SequenceRun {
  prefix: string;
  suffix: string;
  /** Digits in each frame number; 0 when the numbers aren't padded (1, 2 … 10). */
  padding: number;
  first: number;
  last: number;
  count: number;
  /** Frame numbers missing between the first and last of the whole group (not only this run). */
  gaps: number;
}

function isPadded(digits: string): boolean {
  return digits.length > 1 && digits.startsWith("0");
}

/**
 * The run of consecutive frames around `name` among `siblings` (the names in its
 * folder). Null when `name` isn't a frame or stands alone: a single still is a
 * picture, not a clip. Frames must match in prefix, extension (case included, as
 * Mac and Linux tell them apart) and padding.
 */
export function findSequenceRun(name: string, siblings: readonly string[]): SequenceRun | null {
  const me = parseFrameName(name);
  if (!me || !FRAME_EXTENSIONS.has(me.suffix.slice(1).toLowerCase())) return null;
  const padded = isPadded(me.digits);

  const numbers = new Set<number>();
  for (const sibling of siblings) {
    const frame = parseFrameName(sibling);
    if (!frame || frame.prefix !== me.prefix || frame.suffix !== me.suffix) continue;
    if (padded ? frame.digits.length !== me.digits.length : isPadded(frame.digits)) continue;
    numbers.add(frame.number);
  }
  numbers.add(me.number);

  const sorted = [...numbers].sort((a, b) => a - b);
  let first = me.number;
  while (numbers.has(first - 1)) first -= 1;
  let last = me.number;
  while (numbers.has(last + 1)) last += 1;
  const count = last - first + 1;
  if (count < 2) return null;

  const lowest = sorted[0] ?? me.number;
  const highest = sorted[sorted.length - 1] ?? me.number;
  return {
    prefix: me.prefix,
    suffix: me.suffix,
    padding: padded ? me.digits.length : 0,
    first,
    last,
    count,
    gaps: highest - lowest + 1 - sorted.length,
  };
}

function frameNumberText(run: SequenceRun, n: number): string {
  return run.padding > 0 ? String(n).padStart(run.padding, "0") : String(n);
}

/** The file name of frame `n` in the run. */
export function frameFileName(run: SequenceRun, n: number): string {
  return `${run.prefix}${frameNumberText(run, n)}${run.suffix}`;
}

/**
 * The pattern ffmpeg's image sequence reader takes for the run's file names,
 * e.g. "plate.%04d.dpx". A literal "%" in a name is doubled so it stays literal.
 */
export function ffmpegFramePattern(run: SequenceRun): string {
  const literal = (text: string) => text.replaceAll("%", "%%");
  const number = run.padding > 0 ? `%0${run.padding}d` : "%d";
  return `${literal(run.prefix)}${number}${literal(run.suffix)}`;
}

/** How to show the run to a person, e.g. "plate.[1001-1240].dpx". */
export function sequenceLabel(run: SequenceRun): string {
  return `${run.prefix}[${frameNumberText(run, run.first)}-${frameNumberText(run, run.last)}]${run.suffix}`;
}
