// How numbers read in the UI (CLAUDE.md "Numbers in UI and docs").

const UNITS = ["KB", "MB", "GB", "TB"] as const;

/**
 * A byte count as KB, MB, GB or TB: one decimal under ten ("8.6 GB"), none
 * from ten up ("412 GB"). Units are binary (1 KB = 1024 bytes), which is what
 * Windows Explorer shows for the same drive.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (unit < UNITS.length - 1 && Math.round(value) >= 1024) {
    value /= 1024;
    unit += 1;
  }
  const oneDecimal = Math.round(value * 10) / 10;
  const text = oneDecimal < 10 ? oneDecimal.toFixed(1) : String(Math.round(value));
  return `${text} ${UNITS[unit]}`;
}

/** Share of a volume in use, 0–100, or null when either figure is unknown. */
export function usedPercent(totalBytes: number | null, freeBytes: number | null): number | null {
  if (totalBytes === null || freeBytes === null || totalBytes <= 0) return null;
  const used = ((totalBytes - freeBytes) / totalBytes) * 100;
  return Math.min(100, Math.max(0, used));
}
