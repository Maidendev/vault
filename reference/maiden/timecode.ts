// Timecode maths shared by the monitor, the timeline, the settings dialog and
// the render (which writes the start timecode into the file).

export function isDropFrameRate(fps: number): boolean {
  return Math.abs(fps - 29.97) < 0.01 || Math.abs(fps - 59.94) < 0.01;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * HH:MM:SS:FF. Non-drop counts frames straight through; drop-frame skips the
 * first two frame numbers (four at 59.94) of every minute that isn't a
 * multiple of ten, which is what keeps the readout on the wall clock.
 * `startFrames` is the first frame's position on that count (a real frame
 * count, not a label): see timecodeToFrames for the inverse.
 */
export function fmtTimecode(seconds: number, fps: number, dropFrame = false, startFrames = 0): string {
  if (!Number.isFinite(seconds)) seconds = 0;
  const nominal = Math.round(fps);
  let frame = Math.max(0, Math.round(seconds * fps)) + startFrames;

  if (dropFrame && isDropFrameRate(fps)) {
    const dropPerMinute = nominal === 60 ? 4 : 2;
    const framesPerMinute = nominal * 60 - dropPerMinute;
    const framesPerTenMinutes = framesPerMinute * 10 + dropPerMinute;
    const tenMinuteBlocks = Math.floor(frame / framesPerTenMinutes);
    const remainder = frame % framesPerTenMinutes;
    const extraMinutes = remainder < dropPerMinute ? 0 : Math.floor((remainder - dropPerMinute) / framesPerMinute);
    frame += dropPerMinute * (tenMinuteBlocks * 9 + extraMinutes);
  }

  const ff = frame % nominal;
  const totalSeconds = Math.floor(frame / nominal);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600) % 24;
  const sep = dropFrame && isDropFrameRate(fps) ? ";" : ":";
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}${sep}${pad(ff)}`;
}

export type TimecodeParse = { ok: true; frames: number } | { ok: false; error: string };

/**
 * A typed timecode ("01:00:00:00", "1:0:0:0", "01;00;00;00", or "00:10:00" as
 * minutes:seconds:frames) → the real frame count it stands for, the inverse of
 * fmtTimecode's start. Drop-frame labels that do not exist (the dropped frame
 * numbers at the top of a non-tenth minute) are refused with a reason.
 */
export function timecodeToFrames(input: string, fps: number, dropFrame = false): TimecodeParse {
  const s = input.trim();
  if (!s) return { ok: false, error: "Enter a timecode like 01:00:00:00" };
  if (!/^\d{1,2}([:;]\d{1,2}){0,3}$/.test(s)) return { ok: false, error: "Use hours:minutes:seconds:frames, like 01:00:00:00" };
  const parts = s.split(/[:;]/).map((p) => parseInt(p, 10));
  while (parts.length < 4) parts.unshift(0);
  const [hh, mm, ss, ff] = parts;
  const nominal = Math.round(fps);
  if (mm > 59 || ss > 59) return { ok: false, error: "Minutes and seconds go up to 59" };
  if (ff >= nominal) return { ok: false, error: `Frames go up to ${nominal - 1} at ${nominal} fps` };
  if (hh > 23) return { ok: false, error: "Hours go up to 23" };
  const totalMinutes = hh * 60 + mm;
  let frames = (totalMinutes * 60 + ss) * nominal + ff;
  if (dropFrame && isDropFrameRate(fps)) {
    const dropPerMinute = nominal === 60 ? 4 : 2;
    if (ss === 0 && ff < dropPerMinute && mm % 10 !== 0) {
      return { ok: false, error: `${pad(hh)};${pad(mm)};${pad(ss)};${pad(ff)} doesn't exist in drop-frame — frames 0–${dropPerMinute - 1} are skipped at the start of every minute except every tenth` };
    }
    frames -= dropPerMinute * (totalMinutes - Math.floor(totalMinutes / 10));
  }
  return { ok: true, frames };
}

/**
 * The frame rate as ffmpeg should be told it: the broadcast rates are exact
 * fractions (29.97 is 30000/1001, which is what drop-frame timecode and every
 * delivery spec mean), and a rounded 29.97 would drift against them.
 */
export function exactRate(fps: number): string {
  const rates: [number, string][] = [
    [23.976, "24000/1001"], [29.97, "30000/1001"], [47.952, "48000/1001"], [59.94, "60000/1001"], [119.88, "120000/1001"],
  ];
  for (const [approx, exact] of rates) if (Math.abs(fps - approx) < 0.005) return exact;
  return String(fps);
}
