// Integer-frame time for the edit services.
//
// Every edit decision in the services (assembly, head format, textless, ad
// breaks, marketing cuts) is made in whole frames against an exact rational
// rate, never in floating-point seconds. Vendor and model times arrive as
// seconds; they cross into frames exactly once, at the adapter boundary, with
// secondsToFrame, and are snapped to a shot cut or word gap after that.
//
// shared/timecode.ts stays the seconds-based readout used by the monitor; this
// module is its frame-native counterpart and shares the same drop-frame rules.

import { z } from "zod";

export const Rational = z.object({ num: z.number().int().positive(), den: z.number().int().positive() });
export type Rational = z.infer<typeof Rational>;

/** [start, end) in frames. */
export const FrameRange = z.object({ start: z.number().int(), end: z.number().int() });
export type FrameRange = z.infer<typeof FrameRange>;

const KNOWN: [number, Rational][] = [
  [23.976, { num: 24000, den: 1001 }],
  [29.97, { num: 30000, den: 1001 }],
  [47.952, { num: 48000, den: 1001 }],
  [59.94, { num: 60000, den: 1001 }],
  [119.88, { num: 120000, den: 1001 }],
];

/** A probed float rate ("23.976", 29.97) to its exact fraction. */
export function rationalFromFps(fps: number): Rational {
  for (const [approx, r] of KNOWN) if (Math.abs(fps - approx) < 0.005) return r;
  if (Number.isInteger(fps)) return { num: fps, den: 1 };
  // Odd rates (12.5, 7.5): keep three decimals of precision as a fraction.
  return { num: Math.round(fps * 1000), den: 1000 };
}

/** ffprobe's "24000/1001" form. */
export function parseRational(s: string): Rational | null {
  const m = s.trim().match(/^(\d+)(?:\/(\d+))?$/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  const den = m[2] ? parseInt(m[2], 10) : 1;
  if (!num || !den) return null;
  return { num, den };
}

export function fpsOf(r: Rational): number {
  return r.num / r.den;
}

export function rationalToString(r: Rational): string {
  return r.den === 1 ? String(r.num) : `${r.num}/${r.den}`;
}

/** The integer frames-per-second a timecode counts in (24 for 23.976). */
export function nominalFps(r: Rational): number {
  return Math.round(r.num / r.den);
}

export function isDropFrameRational(r: Rational): boolean {
  const n = nominalFps(r);
  return r.den === 1001 && (n === 30 || n === 60);
}

/**
 * Seconds to the frame they fall in. This is the one place float time becomes
 * frames; `mode` says which neighbour wins when a vendor time lands between.
 */
export function secondsToFrame(seconds: number, r: Rational, mode: "floor" | "round" | "ceil" = "round"): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  const exact = (seconds * r.num) / r.den;
  // A hair of tolerance so 1.001 s at 1000/1001 stays frame 1, not 0.999.
  const eps = 1e-6;
  if (mode === "floor") return Math.floor(exact + eps);
  if (mode === "ceil") return Math.ceil(exact - eps);
  return Math.round(exact);
}

/** A frame index to seconds, for ffmpeg arguments and display only. */
export function frameToSeconds(frame: number, r: Rational): number {
  return (frame * r.den) / r.num;
}

/** ms to a whole number of frames (rounded), e.g. editorial padding. */
export function msToFrames(ms: number, r: Rational): number {
  return Math.round((ms / 1000) * (r.num / r.den));
}

export function rangeLength(r: FrameRange): number {
  return Math.max(0, r.end - r.start);
}

export function rangesOverlap(a: FrameRange, b: FrameRange): boolean {
  return a.start < b.end && b.start < a.end;
}

/** A frame index to HH:MM:SS:FF (";" before frames in drop-frame). */
export function framesToTimecode(frame: number, r: Rational, dropFrame = isDropFrameRational(r)): string {
  const nominal = nominalFps(r);
  let f = Math.max(0, Math.floor(frame));
  const df = dropFrame && isDropFrameRational(r);
  if (df) {
    const drop = nominal === 60 ? 4 : 2;
    const perMinute = nominal * 60 - drop;
    const perTen = perMinute * 10 + drop;
    const tens = Math.floor(f / perTen);
    const rem = f % perTen;
    const extra = rem < drop ? 0 : Math.floor((rem - drop) / perMinute);
    f += drop * (tens * 9 + extra);
  }
  const ff = f % nominal;
  const total = Math.floor(f / nominal);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(total / 3600) % 24)}:${p(Math.floor(total / 60) % 60)}:${p(total % 60)}${df ? ";" : ":"}${p(ff)}`;
}

/** HH:MM:SS:FF (either separator) to a frame index; null for an invalid or dropped label. */
export function timecodeToFrame(tc: string, r: Rational, dropFrame = isDropFrameRational(r)): number | null {
  const m = tc.trim().match(/^(\d{1,2})[:;](\d{1,2})[:;](\d{1,2})[:;.](\d{1,3})$/);
  if (!m) return null;
  const [hh, mm, ss, ff] = m.slice(1).map((x) => parseInt(x, 10));
  const nominal = nominalFps(r);
  if (mm > 59 || ss > 59 || ff >= nominal) return null;
  const minutes = hh * 60 + mm;
  let frames = (minutes * 60 + ss) * nominal + ff;
  if (dropFrame && isDropFrameRational(r)) {
    const drop = nominal === 60 ? 4 : 2;
    if (ss === 0 && ff < drop && mm % 10 !== 0) return null;
    frames -= drop * (minutes - Math.floor(minutes / 10));
  }
  return frames;
}

/** Convert a frame count between two rates (nearest frame). */
export function convertFrames(frame: number, from: Rational, to: Rational): number {
  return Math.round((frame * from.den * to.num) / (from.num * to.den));
}
