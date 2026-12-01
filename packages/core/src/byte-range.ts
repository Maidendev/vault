// HTTP byte ranges, for serving video that can be seeked. Pure so it can be
// tested without a server: the desktop media protocol uses it for `Range`.

/** First and last byte, both inclusive. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Reads a `Range` header for a file of `size` bytes.
 *   - a range      → the bytes to send (206)
 *   - null         → send the whole file (no header, or one we don't act on)
 *   - "unsatisfiable" → answer 416
 * Only one range is supported; a list of ranges is treated as no header, which
 * the HTTP spec allows.
 */
export function parseByteRange(
  header: string | null,
  size: number,
): ByteRange | "unsatisfiable" | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return null;

  if (first === "") {
    // "-500": the last 500 bytes.
    const suffix = Number(last);
    if (suffix === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(first);
  if (start >= size) return "unsatisfiable";
  const end = last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (end < start) return null;
  return { start, end };
}
