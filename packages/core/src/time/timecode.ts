// Timecode as people read and type it. Ported from Maiden's
// shared/timecode.ts (reference/maiden/timecode.ts), rebased onto integer
// frames and rational rates: Maiden's file works in float seconds and a float
// fps, which Vault's rules don't allow. Left behind on purpose: fmtTimecode
// (seconds in) and exactRate (use rationalToString(rationalFromFps(fps))).

import type { Rate } from "../schemas/time";
import { framesToTimecode, isDropFrameRational, nominalFps } from "./rational";

/**
 * The label for `frame` of a clip whose first frame sits at `startFrame` on
 * the timecode count (a real frame count, not a label: get it from the file's
 * start timecode with timecodeToFrame). Drop-frame is off unless asked for,
 * and only applies at 29.97 and 59.94.
 */
export function formatTimecode(
  frame: number,
  rate: Rate,
  opts: { dropFrame?: boolean; startFrame?: number } = {},
): string {
  return framesToTimecode(frame + (opts.startFrame ?? 0), rate, opts.dropFrame ?? false);
}

export type TimecodeParse = { ok: true; frame: number } | { ok: false; error: string };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * A typed timecode ("01:00:00:00", "1:0:0:0", "01;00;00;00", or "00:10:00" as
 * minutes:seconds:frames) to the real frame count it stands for. Unlike
 * timecodeToFrame this accepts short forms and says why an entry was refused,
 * including drop-frame labels that don't exist.
 */
export function parseTimecodeInput(input: string, rate: Rate, dropFrame = false): TimecodeParse {
  const s = input.trim();
  if (!s) return { ok: false, error: "Enter a timecode like 01:00:00:00" };
  if (!/^\d{1,2}([:;]\d{1,2}){0,3}$/.test(s)) {
    return { ok: false, error: "Use hours:minutes:seconds:frames, like 01:00:00:00" };
  }
  const parts = s.split(/[:;]/).map((p) => parseInt(p, 10));
  while (parts.length < 4) parts.unshift(0);
  const [hh, mm, ss, ff] = parts;
  const nominal = nominalFps(rate);
  if (mm > 59 || ss > 59) return { ok: false, error: "Minutes and seconds go up to 59" };
  if (ff >= nominal) {
    return { ok: false, error: `Frames go up to ${nominal - 1} at ${nominal} fps` };
  }
  if (hh > 23) return { ok: false, error: "Hours go up to 23" };
  const totalMinutes = hh * 60 + mm;
  let frame = (totalMinutes * 60 + ss) * nominal + ff;
  if (dropFrame && isDropFrameRational(rate)) {
    const dropPerMinute = nominal === 60 ? 4 : 2;
    if (ss === 0 && ff < dropPerMinute && mm % 10 !== 0) {
      return {
        ok: false,
        error: `${pad(hh)};${pad(mm)};${pad(ss)};${pad(ff)} doesn't exist in drop-frame — frames 0–${dropPerMinute - 1} are skipped at the start of every minute except every tenth`,
      };
    }
    frame -= dropPerMinute * (totalMinutes - Math.floor(totalMinutes / 10));
  }
  return { ok: true, frame };
}
