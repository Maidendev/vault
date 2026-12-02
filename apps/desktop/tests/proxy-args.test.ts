import assert from "node:assert/strict";
import { proxyArgs, proxyVideoFilter } from "../src/main/media/proxy-args";

// Unit tests never run ffmpeg: they check the argument list it would be given.

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

// --- a ProRes file with sound ------------------------------------------------
const video = proxyArgs({
  input: { kind: "file", path: "F:\\Media\\Day 03\\clip one.mov" },
  output: "C:\\cache\\ab\\abc.mp4.partial",
  hasVideo: true,
  hasAudio: true,
  hdr: null,
  longestSide: 1280,
});
// One argument per value: the path is a single element even with spaces.
assert.equal(after(video, "-i"), "file:F:\\Media\\Day 03\\clip one.mov");
assert.equal(video[video.length - 1], "file:C:\\cache\\ab\\abc.mp4.partial");
// Only the file itself and our pipes may be opened: a playlist inside a "video" can't fetch a URL.
assert.equal(after(video, "-protocol_whitelist"), "file,pipe");
assert.ok(video.indexOf("-protocol_whitelist") < video.indexOf("-i"));
// Always an MP4 with H.264 and AAC, whatever the extension of the temporary name.
assert.equal(after(video, "-f"), "mp4");
assert.equal(after(video, "-c:v"), "libx264");
assert.equal(after(video, "-c:a"), "aac");
assert.equal(after(video, "-pix_fmt"), "yuv420p");
assert.ok(video.includes("+faststart"));
// Progress comes out on stdout; the first video and first audio track only.
assert.equal(after(video, "-progress"), "pipe:1");
assert.ok(video.includes("-nostdin") && video.includes("-nostats"));
assert.deepEqual(
  video.flatMap((a, i) => (a === "-map" ? [video[i + 1]] : [])),
  ["0:v:0", "0:a:0"],
);
assert.ok(video.includes("-sn") && video.includes("-dn"));
// Never overwrites by accident elsewhere: the one output is the last argument, with -y before it.
assert.equal(video[video.length - 2], "-y");

// Tagged as Rec.709 so the player doesn't guess.
for (const [flag, value] of [
  ["-colorspace", "bt709"],
  ["-color_primaries", "bt709"],
  ["-color_trc", "bt709"],
] as const) {
  assert.equal(after(video, flag), value);
}

// --- sizes -------------------------------------------------------------------
const filter = after(video, "-vf") ?? "";
// Fits inside the longest side without enlarging; both sides come out even.
assert.ok(filter.includes("min(1280,iw)") && filter.includes("min(1280,ih)"), filter);
assert.ok(filter.includes("trunc(") && filter.includes("-2"), "even sizes");
assert.ok(filter.endsWith("format=yuv420p"));
// RGB sources (DPX, TIFF, EXR) are converted with the Rec.709 matrix.
assert.ok(filter.includes("out_color_matrix=bt709"));
// An odd request still gives an even size.
assert.ok(proxyVideoFilter(1279, null).includes("min(1280,iw)"));

// --- no picture, no sound ----------------------------------------------------
const soundOnly = proxyArgs({
  input: { kind: "file", path: "D:\\a.aif" },
  output: "x",
  hasVideo: false,
  hasAudio: true,
  hdr: null,
  longestSide: 1280,
});
assert.ok(
  soundOnly.includes("-vn") && !soundOnly.includes("-vf") && !soundOnly.includes("libx264"),
);
assert.equal(after(soundOnly, "-c:a"), "aac");
const silent = proxyArgs({
  input: { kind: "file", path: "D:\\a.mxf" },
  output: "x",
  hasVideo: true,
  hasAudio: false,
  hdr: null,
  longestSide: 1280,
});
assert.ok(silent.includes("-an") && !silent.includes("0:a:0"));

// --- a name that looks like a protocol or an option stays a plain file -------
assert.equal(
  after(
    proxyArgs({
      input: { kind: "file", path: "concat:a|b" },
      output: "x",
      hasVideo: true,
      hasAudio: false,
      hdr: null,
      longestSide: 1280,
    }),
    "-i",
  ),
  "file:concat:a|b",
);

// --- image sequences ---------------------------------------------------------
const seq = proxyArgs({
  input: {
    kind: "sequence",
    pattern: "D:\\Shots\\VFX 019\\plate.%04d.dpx",
    start: 1001,
    rate: { num: 24000, den: 1001 },
    exr: false,
  },
  output: "x",
  hasVideo: true,
  hasAudio: false,
  hdr: null,
  longestSide: 1280,
});
assert.equal(after(seq, "-framerate"), "24000/1001", "an exact rate, not 23.976");
assert.equal(after(seq, "-start_number"), "1001");
assert.equal(after(seq, "-i"), "file:D:\\Shots\\VFX 019\\plate.%04d.dpx");
// Input options come before the input they apply to.
assert.ok(
  seq.indexOf("-framerate") < seq.indexOf("-i") && seq.indexOf("-start_number") < seq.indexOf("-i"),
);
assert.ok(!seq.includes("-apply_trc"), "only EXR gets the sRGB curve");
assert.ok(seq.includes("-an"));

// EXR is linear light: the decoder is told to apply the sRGB curve, before the input.
const exr = proxyArgs({
  input: {
    kind: "sequence",
    pattern: "D:\\x\\a.%04d.exr",
    start: 1,
    rate: { num: 24, den: 1 },
    exr: true,
  },
  output: "x",
  hasVideo: true,
  hasAudio: false,
  hdr: null,
  longestSide: 1280,
});
assert.equal(after(exr, "-apply_trc"), "iec61966_2_1");
assert.ok(exr.indexOf("-apply_trc") < exr.indexOf("-i"));

// --- HDR is tone mapped down to SDR -----------------------------------------
const pq = proxyVideoFilter(1280, "smpte2084");
assert.ok(pq.includes("tin=smpte2084") && pq.includes("tonemap=tonemap=hable"), pq);
assert.ok(pq.endsWith("zscale=t=709:m=709:r=tv,format=yuv420p"), pq);
assert.ok(proxyVideoFilter(1280, "arib-std-b67").includes("tin=arib-std-b67"));
assert.ok(!proxyVideoFilter(1280, null).includes("zscale"));
