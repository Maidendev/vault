import { formatBytes } from "./format";

// How a copy, move or delete reports itself: a speed, a time left and a percentage.
// Pure arithmetic, so the same words show on desktop and anywhere else, and it can
// be tested without moving a file.

const WINDOW_MS = 6_000;
/** Don't promise a time until there is enough to go on. */
const MIN_SPAN_MS = 1_500;

export interface RateTracker {
  /** Record how many bytes are done at this moment. */
  sample(nowMs: number, bytesDone: number): void;
  /** Bytes per second over the last few seconds; 0 until there is enough to go on. */
  bytesPerSecond(): number;
  /** Seconds left at the current speed, or null when it can't be told yet. */
  secondsLeft(bytesRemaining: number): number | null;
  /** Forget the past (after a pause, so the wait doesn't count as slowness). */
  reset(): void;
}

/** Speed over a sliding window of the last few seconds, so it follows the drive, not the average. */
export function createRateTracker(): RateTracker {
  let samples: { at: number; bytes: number }[] = [];

  const rate = (): number => {
    const first = samples[0];
    const last = samples[samples.length - 1];
    if (!first || !last || last.at - first.at < MIN_SPAN_MS) return 0;
    return Math.max(0, ((last.bytes - first.bytes) / (last.at - first.at)) * 1000);
  };

  return {
    sample(nowMs, bytesDone) {
      samples.push({ at: nowMs, bytes: bytesDone });
      const cutoff = nowMs - WINDOW_MS;
      // Keep one sample older than the window so the span stays full length.
      while (samples.length > 2 && (samples[1]?.at ?? nowMs) <= cutoff) samples.shift();
    },
    bytesPerSecond: rate,
    secondsLeft(bytesRemaining) {
      if (bytesRemaining <= 0) return 0;
      const perSecond = rate();
      return perSecond > 0 ? bytesRemaining / perSecond : null;
    },
    reset() {
      samples = [];
    },
  };
}

/** "45 MB/s" (sizes follow the app's number rules, so tens have no decimal). */
export function formatRate(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

/** "12.0%": percentages always carry one decimal. Clamped to 0–100, never rounded up to 100 early. */
export function formatPercent(fraction: number): string {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  return `${(Math.floor(clamped * 1000) / 10).toFixed(1)}%`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How long is left, in the loose words people expect: "About 8 hours and 30 minutes". */
export function formatTimeLeft(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "Calculating…";
  if (seconds < 5) return "A few seconds";
  if (seconds < 60) {
    return `About ${plural(Math.max(5, Math.round(seconds / 5) * 5), "second", "seconds")}`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `About ${plural(minutes, "minute", "minutes")}`;
  // From an hour up, minutes are rounded to five: nobody plans around the exact minute of 8 hours.
  const roundedMinutes = Math.round(minutes / 5) * 5;
  const hours = Math.floor(roundedMinutes / 60);
  const rest = roundedMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const spare = hours % 24;
    return spare === 0
      ? `About ${plural(days, "day", "days")}`
      : `About ${plural(days, "day", "days")} and ${plural(spare, "hour", "hours")}`;
  }
  return rest === 0
    ? `About ${plural(hours, "hour", "hours")}`
    : `About ${plural(hours, "hour", "hours")} and ${plural(rest, "minute", "minutes")}`;
}
