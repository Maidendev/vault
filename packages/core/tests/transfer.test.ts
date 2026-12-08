import assert from "node:assert/strict";
import {
  createRateTracker,
  formatPercent,
  formatRate,
  formatTimeLeft,
  transferControlSchema,
  transferProgressSchema,
  transferRequestSchema,
} from "../src";
import { test } from "./_harness";

const MB = 1024 * 1024;

test("speed follows the last few seconds, not the whole run", () => {
  const rate = createRateTracker();
  assert.equal(rate.bytesPerSecond(), 0, "nothing known yet");
  assert.equal(rate.secondsLeft(100 * MB), null, "no promise without a speed");
  // 10 s at 100 MB/s, then 10 s at 10 MB/s.
  for (let s = 0; s <= 10; s += 1) rate.sample(s * 1000, s * 100 * MB);
  for (let s = 11; s <= 20; s += 1) rate.sample(s * 1000, 1000 * MB + (s - 10) * 10 * MB);
  const now = rate.bytesPerSecond() / MB;
  assert.ok(now > 9.9 && now < 20, `recent speed should be near 10 MB/s, got ${now}`);
});

test("time left is remaining bytes over speed; reset forgets a pause", () => {
  const rate = createRateTracker();
  rate.sample(0, 0);
  rate.sample(2000, 200 * MB); // 100 MB/s
  assert.equal(Math.round(rate.secondsLeft(1000 * MB) ?? -1), 10);
  assert.equal(rate.secondsLeft(0), 0);
  rate.reset();
  assert.equal(rate.bytesPerSecond(), 0);
  assert.equal(rate.secondsLeft(1000 * MB), null);
});

test("words match the app's number rules", () => {
  assert.equal(formatRate(45.5 * MB), "46 MB/s", "tens have no decimal");
  assert.equal(formatRate(8.7 * MB), "8.7 MB/s");
  assert.equal(formatPercent(0.12), "12.0%");
  assert.equal(formatPercent(0.9999), "99.9%", "never shows 100.0% before it's done");
  assert.equal(formatPercent(1), "100.0%");
  assert.equal(formatPercent(-1), "0.0%");
  assert.equal(formatPercent(Number.NaN), "0.0%");
});

test("time left reads like Explorer", () => {
  assert.equal(formatTimeLeft(null), "Calculating…");
  assert.equal(formatTimeLeft(2), "A few seconds");
  assert.equal(formatTimeLeft(42), "About 40 seconds");
  assert.equal(formatTimeLeft(60 * 7), "About 7 minutes");
  assert.equal(formatTimeLeft(8 * 3600 + 30 * 60), "About 8 hours and 30 minutes");
  assert.equal(formatTimeLeft(3 * 3600), "About 3 hours");
  assert.equal(formatTimeLeft(3600), "About 1 hour");
  assert.equal(formatTimeLeft(50 * 3600), "About 2 days and 2 hours");
});

test("transfer messages are parsed, not trusted", () => {
  const ref = { sourceId: "local", volumeId: "v", path: "A/b.mov" };
  const dest = { sourceId: "local", volumeId: "w", path: "" };
  assert.ok(transferRequestSchema.safeParse({ refs: [ref], dest, mode: "move" }).success);
  assert.ok(!transferRequestSchema.safeParse({ refs: [], dest, mode: "move" }).success);
  assert.ok(!transferRequestSchema.safeParse({ refs: [ref], dest, mode: "delete" }).success);
  assert.ok(transferControlSchema.safeParse({ id: "a1", action: "pause" }).success);
  assert.ok(!transferControlSchema.safeParse({ id: "a1", action: "kill" }).success);
  const progress = {
    id: "a1",
    kind: "copy",
    phase: "running",
    from: "E:",
    to: "H:",
    current: "SLOTH_016_0030.mov",
    itemsDone: 64,
    itemsTotal: 2296,
    bytesDone: 1024,
    bytesTotal: 2048,
    bytesPerSecond: 10,
    secondsLeft: null,
    message: "",
  };
  assert.ok(transferProgressSchema.safeParse(progress).success);
  assert.ok(!transferProgressSchema.safeParse({ ...progress, bytesDone: -1 }).success);
});
