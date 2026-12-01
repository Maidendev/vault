// Names that are safe on both Windows and macOS, so a drive can move between
// machines without a file becoming unreachable.

/** \ / : * ? " < > | and control characters. */
// eslint-disable-next-line no-control-regex
const ILLEGAL = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export const MAX_NAME_BYTES = 255;

/**
 * Replaces characters no file name may hold with "_", and trims what Windows
 * silently drops (leading spaces, trailing spaces and dots).
 */
export function sanitizeStem(stem: string): string {
  return stem
    .replace(ILLEGAL, "_")
    .replace(/^\s+/, "")
    .replace(/[\s.]+$/, "");
}

/** Windows refuses CON, NUL, COM1… as a file name, with or without an extension. */
export function isReservedWindowsName(stem: string): boolean {
  return RESERVED_WINDOWS.test(stem);
}

/** Length in UTF-8 bytes, which is what file systems count (255 at most). */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}
