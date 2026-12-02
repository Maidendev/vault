import assert from "node:assert/strict";
import {
  DEFAULT_SEQUENCE_RATE,
  FRAME_RATE_PRESETS,
  buildMediaUrl,
  ffmpegFramePattern,
  findSequenceRun,
  frameFileName,
  isFrameName,
  parseFrameName,
  parseMediaUrl,
  playbackPlanSchema,
  sequenceLabel,
} from "../src";
import { test } from "./_harness";

const frames = (prefix: string, from: number, to: number, ext: string, pad = 4) =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => `${prefix}${String(from + i).padStart(pad, "0")}${ext}`,
  );

test("frame names: the last number before the extension is the frame", () => {
  assert.deepEqual(parseFrameName("VFX_019_000_plate.0001.exr"), {
    prefix: "VFX_019_000_plate.",
    digits: "0001",
    number: 1,
    suffix: ".exr",
  });
  assert.equal(parseFrameName("plate1001.dpx")?.prefix, "plate");
  assert.equal(parseFrameName("shot12_v03.0007.tif")?.number, 7);
  assert.equal(parseFrameName("notes.txt"), null);
  assert.equal(parseFrameName("clip.mov"), null);
  // A long run of digits is a date or an id, not a frame number.
  assert.equal(parseFrameName("scan_20261201123456.tif"), null);
});

test("which files can be frames", () => {
  for (const name of [
    "a.0001.dpx",
    "a_0001.EXR",
    "a1.tif",
    "a.0001.tiff",
    "a.0001.png",
    "a.0001.jpg",
  ]) {
    assert.ok(isFrameName(name), name);
  }
  assert.ok(!isFrameName("movie01.mp4"));
  assert.ok(!isFrameName("readme.md"));
  assert.ok(!isFrameName("plate.dpx"), "no number");
});

test("a padded run is found from any frame in it, and plays whole", () => {
  const names = [
    ...frames("plate.", 1001, 1240, ".dpx"),
    "plate.txt",
    "other.0001.dpx",
    "Thumbs.db",
  ];
  for (const pick of ["plate.1001.dpx", "plate.1120.dpx", "plate.1240.dpx"]) {
    const run = findSequenceRun(pick, names);
    assert.ok(run, pick);
    assert.equal(run.first, 1001);
    assert.equal(run.last, 1240);
    assert.equal(run.count, 240);
    // No leading zero, so plain numbers: "%d" reads 1001 as well as "%04d" would.
    assert.equal(run.padding, 0);
    assert.equal(ffmpegFramePattern(run), "plate.%d.dpx");
    assert.equal(run.gaps, 0);
  }
});

test("a zero-padded run keeps its width", () => {
  const run = findSequenceRun("plate.0007.dpx", frames("plate.", 1, 240, ".dpx", 4));
  assert.equal(run?.padding, 4);
  assert.equal(run?.count, 240);
  assert.equal(ffmpegFramePattern(run!), "plate.%04d.dpx");
  assert.equal(sequenceLabel(run!), "plate.[0001-0240].dpx");
  assert.equal(frameFileName(run!, 12), "plate.0012.dpx");
});

test("a single still is a picture, not a clip", () => {
  assert.equal(findSequenceRun("photo.0001.dpx", ["photo.0001.dpx"]), null);
  assert.equal(findSequenceRun("photo.0001.dpx", ["photo.0001.dpx", "photo.0005.dpx"]), null);
  assert.equal(findSequenceRun("readme.txt", ["readme.txt"]), null);
});

test("frames must match in prefix, extension and padding", () => {
  const names = [
    ...frames("a.", 1, 5, ".exr"),
    ...frames("a.", 1, 9, ".dpx"), // another format of the same name
    ...frames("b.", 1, 9, ".exr"), // another shot
    "a.00006.exr", // wider padding is not the same sequence
  ];
  const run = findSequenceRun("a.0003.exr", names);
  assert.equal(run?.count, 5);
  assert.equal(run?.suffix, ".exr");
  // Extension case matters: Mac and Linux tell a.EXR from a.exr.
  assert.equal(findSequenceRun("a.0001.exr", [...frames("a.", 1, 4, ".EXR"), "a.0001.exr"]), null);
});

test("a gap ends the run; the rest of the group is counted as missing", () => {
  const names = [...frames("p.", 1, 10, ".tif"), ...frames("p.", 13, 20, ".tif")];
  const early = findSequenceRun("p.0004.tif", names);
  assert.equal(early?.first, 1);
  assert.equal(early?.last, 10);
  assert.equal(early?.count, 10);
  assert.equal(early?.gaps, 2);
  const late = findSequenceRun("p.0015.tif", names);
  assert.equal(late?.first, 13);
  assert.equal(late?.last, 20);
});

test("unpadded numbers (1, 2 … 10, 100) are one sequence", () => {
  const names = [
    "f1.png",
    "f2.png",
    "f3.png",
    "f10.png",
    "f4.png",
    "f5.png",
    "f6.png",
    "f7.png",
    "f8.png",
    "f9.png",
    "f01.png",
  ];
  const run = findSequenceRun("f5.png", names);
  assert.equal(run?.first, 1);
  assert.equal(run?.last, 10);
  assert.equal(run?.padding, 0);
  assert.equal(ffmpegFramePattern(run!), "f%d.png");
  assert.equal(frameFileName(run!, 10), "f10.png");
});

test("ffmpeg's number pattern, with a literal % kept literal", () => {
  const run = findSequenceRun("100%_plate.0007.dpx", frames("100%_plate.", 1, 9, ".dpx"));
  assert.equal(run?.prefix, "100%_plate.");
  assert.equal(ffmpegFramePattern(run!), "100%%_plate.%04d.dpx");
  assert.equal(frameFileName(run!, 3), "100%_plate.0003.dpx");
});

test("the label shows the range", () => {
  const run = findSequenceRun("plate.1001.dpx", frames("plate.", 1001, 1240, ".dpx"));
  assert.equal(sequenceLabel(run!), "plate.[1001-1240].dpx");
});

test("frame rate choices are exact rationals", () => {
  assert.deepEqual(DEFAULT_SEQUENCE_RATE, { num: 24, den: 1 });
  const ntsc = FRAME_RATE_PRESETS.find((p) => p.label === "23.976");
  assert.deepEqual(ntsc?.rate, { num: 24000, den: 1001 });
  for (const p of FRAME_RATE_PRESETS) {
    assert.ok(Number.isInteger(p.rate.num) && Number.isInteger(p.rate.den) && p.rate.den > 0);
  }
});

test("a proxy address round-trips and only accepts our own ids", () => {
  const id = `${"ab".repeat(20)}.mp4`;
  const url = buildMediaUrl({ kind: "proxy", id });
  assert.equal(url, `vault-media://proxy/${id}`);
  assert.deepEqual(parseMediaUrl(url), { kind: "proxy", id });
  assert.deepEqual(parseMediaUrl(`vault-media://proxy/${"cd".repeat(20)}.m4a`), {
    kind: "proxy",
    id: `${"cd".repeat(20)}.m4a`,
  });
  for (const bad of [
    "vault-media://proxy/",
    "vault-media://proxy/../secret.mp4",
    "vault-media://proxy/abc.mp4",
    `vault-media://proxy/${"ab".repeat(20)}.mov`,
    `vault-media://proxy/${"AB".repeat(20)}.mp4`,
    `vault-media://proxy/x/${"ab".repeat(20)}.mp4`,
    `vault-media://proxy/%2e%2e%2f${"ab".repeat(20)}.mp4`,
  ]) {
    assert.equal(parseMediaUrl(bad), null, bad);
  }
});

test("a proxy plan from an older sender still parses (progress and error default)", () => {
  const plan = playbackPlanSchema.parse({ kind: "proxy", url: null, ready: false });
  assert.deepEqual(plan, { kind: "proxy", url: null, ready: false, progress: null, error: null });
  assert.ok(
    !playbackPlanSchema.safeParse({ kind: "proxy", url: null, ready: false, progress: 1.5 })
      .success,
  );
});
