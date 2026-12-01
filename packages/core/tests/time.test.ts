import assert from "node:assert/strict";
import {
  convertFrames,
  formatTimecode,
  frameToSeconds,
  framesToTimecode,
  isDropFrameRational,
  nominalFps,
  parseRational,
  parseTimecodeInput,
  rangeLength,
  rangesOverlap,
  rationalFromFps,
  rationalToString,
  secondsToFrame,
  timecodeToFrame,
  type Rate,
} from "../src";
import { test } from "./_harness";

const R23: Rate = { num: 24000, den: 1001 };
const R24: Rate = { num: 24, den: 1 };
const R25: Rate = { num: 25, den: 1 };
const R29: Rate = { num: 30000, den: 1001 };
const R59: Rate = { num: 60000, den: 1001 };

test("float rates become exact fractions", () => {
  assert.deepEqual(rationalFromFps(23.976), R23);
  assert.deepEqual(rationalFromFps(23.98), R23);
  assert.deepEqual(rationalFromFps(29.97), R29);
  assert.deepEqual(rationalFromFps(59.94), R59);
  assert.deepEqual(rationalFromFps(25), R25);
  assert.deepEqual(rationalFromFps(12.5), { num: 12500, den: 1000 });
});

test("ffprobe's rate strings", () => {
  assert.deepEqual(parseRational("24000/1001"), R23);
  assert.deepEqual(parseRational(" 25 "), R25);
  assert.equal(parseRational("0/0"), null);
  assert.equal(parseRational("24/0"), null);
  assert.equal(parseRational("23.976"), null);
  assert.equal(rationalToString(R23), "24000/1001");
  assert.equal(rationalToString(R25), "25");
});

test("nominal rate and drop-frame rates", () => {
  assert.equal(nominalFps(R23), 24);
  assert.equal(nominalFps(R29), 30);
  assert.equal(isDropFrameRational(R29), true);
  assert.equal(isDropFrameRational(R59), true);
  assert.equal(isDropFrameRational(R23), false);
  assert.equal(isDropFrameRational({ num: 30, den: 1 }), false);
});

test("seconds cross into frames once", () => {
  assert.equal(secondsToFrame(1, R24), 24);
  assert.equal(secondsToFrame(1, R23, "floor"), 23);
  assert.equal(secondsToFrame(1, R23, "ceil"), 24);
  assert.equal(secondsToFrame(1.001, { num: 1000, den: 1001 }, "floor"), 1);
  assert.equal(secondsToFrame(-3, R24), 0);
  assert.equal(secondsToFrame(Number.NaN, R24), 0);
  assert.equal(frameToSeconds(24000, R23), 1001);
});

test("a 23.976 clip with start TC 01:00:00:00 reads right on frame 0 and on the last frame", () => {
  const start = timecodeToFrame("01:00:00:00", R23);
  assert.equal(start, 86400);
  assert.equal(formatTimecode(0, R23, { startFrame: start ?? 0 }), "01:00:00:00");
  // 00:02:14:06 long = 3,222 frames; the last one is 01:02:14:05.
  const length = (2 * 60 + 14) * 24 + 6;
  assert.equal(formatTimecode(length - 1, R23, { startFrame: start ?? 0 }), "01:02:14:05");
  // The note check from Phase 4: 01:00:41:03 lands on the same frame both ways.
  const note = timecodeToFrame("01:00:41:03", R23);
  assert.equal(note, 86400 + 41 * 24 + 3);
  assert.equal(framesToTimecode(note ?? 0, R23), "01:00:41:03");
});

test("non-drop counts straight through", () => {
  assert.equal(framesToTimecode(0, R25), "00:00:00:00");
  assert.equal(framesToTimecode(25 * 3600, R25), "01:00:00:00");
  assert.equal(framesToTimecode(1800, R29, false), "00:01:00:00");
  assert.equal(timecodeToFrame("00:01:00:00", R29, false), 1800);
});

test("drop-frame skips two labels a minute at 29.97, four at 59.94, except every tenth minute", () => {
  assert.equal(framesToTimecode(1799, R29), "00:00:59;29");
  assert.equal(framesToTimecode(1800, R29), "00:01:00;02");
  assert.equal(framesToTimecode(17982, R29), "00:10:00;00");
  assert.equal(framesToTimecode(107892, R29), "01:00:00;00");
  assert.equal(framesToTimecode(3600, R59), "00:01:00;04");
  assert.equal(timecodeToFrame("00:01:00;02", R29), 1800);
  assert.equal(timecodeToFrame("00:01:00;00", R29), null);
  assert.equal(timecodeToFrame("00:10:00;00", R29), 17982);
  assert.equal(timecodeToFrame("00:01:00;03", R59), null);
});

test("timecode and frame round-trip at every rate", () => {
  for (const rate of [R23, R24, R25, R29, R59]) {
    for (let frame = 0; frame < 40000; frame += 7) {
      const tc = framesToTimecode(frame, rate);
      assert.equal(timecodeToFrame(tc, rate), frame, `${tc} at ${rationalToString(rate)}`);
    }
  }
});

test("labels that can't exist are refused", () => {
  assert.equal(timecodeToFrame("00:00:00:24", R24), null);
  assert.equal(timecodeToFrame("00:60:00:00", R24), null);
  assert.equal(timecodeToFrame("nonsense", R24), null);
});

test("typed timecode: short forms, reasons, drop-frame", () => {
  assert.deepEqual(parseTimecodeInput("01:00:00:00", R23), { ok: true, frame: 86400 });
  assert.deepEqual(parseTimecodeInput("1:0:0:0", R23), { ok: true, frame: 86400 });
  assert.deepEqual(parseTimecodeInput("00:10:00", R24), { ok: true, frame: 240 });
  assert.deepEqual(parseTimecodeInput("12", R24), { ok: true, frame: 12 });
  assert.deepEqual(parseTimecodeInput("00:01:00;02", R29, true), { ok: true, frame: 1800 });
  for (const bad of ["", "abc", "00:00:00:24", "00:61:00:00", "24:00:00:00"]) {
    const parsed = parseTimecodeInput(bad, R24);
    assert.equal(parsed.ok, false, bad);
    if (!parsed.ok) assert.ok(parsed.error.length > 0);
  }
  const dropped = parseTimecodeInput("00:01:00;00", R29, true);
  assert.equal(dropped.ok, false);
  if (!dropped.ok) assert.match(dropped.error, /drop-frame/);
});

test("formatTimecode only drops frames when asked", () => {
  assert.equal(formatTimecode(1800, R29), "00:01:00:00");
  assert.equal(formatTimecode(1800, R29, { dropFrame: true }), "00:01:00;02");
  assert.equal(formatTimecode(1800, R23, { dropFrame: true }), "00:01:15:00");
});

test("ranges and rate conversion", () => {
  assert.equal(rangeLength({ start: 10, end: 34 }), 24);
  assert.equal(rangeLength({ start: 10, end: 4 }), 0);
  assert.equal(rangesOverlap({ start: 0, end: 10 }, { start: 9, end: 12 }), true);
  assert.equal(rangesOverlap({ start: 0, end: 10 }, { start: 10, end: 12 }), false);
  assert.equal(convertFrames(24, R24, { num: 48, den: 1 }), 48);
  assert.equal(convertFrames(24000, R23, R24), 24024);
});
