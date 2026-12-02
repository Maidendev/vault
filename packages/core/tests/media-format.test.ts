import assert from "node:assert/strict";
import {
  channelsLabel,
  codecLabel,
  colourRangeLabel,
  containerLabel,
  formatBitrate,
  formatDuration,
  formatFrameRate,
  formatSampleRate,
  gopLabel,
  mediaInfoSchema,
  pixelFormatFacts,
  scanLabel,
} from "../src";
import { test } from "./_harness";

test("codec names read the way MaidenPlayer words them", () => {
  assert.equal(codecLabel("video", "h264", "High"), "H.264/AVC (High)");
  assert.equal(codecLabel("video", "hevc", "Main 10"), "H.265/HEVC (Main 10)");
  assert.equal(codecLabel("audio", "aac", "LC"), "AAC (LC)");
  assert.equal(codecLabel("audio", "pcm_s24le", null), "PCM 24-bit");
  // ProRes is named by its tag, not by ffmpeg's profile text.
  assert.equal(codecLabel("video", "prores", "XQ", "ap4x"), "Apple ProRes (4444 XQ)");
  assert.equal(codecLabel("video", "prores", "HQ", "apch"), "Apple ProRes (422 HQ)");
  assert.equal(codecLabel("video", "prores", "HQ", null), "Apple ProRes (HQ)");
  // Unknown codecs are shown as ffmpeg names them, upper-cased, never hidden.
  assert.equal(codecLabel("video", "smvjpeg", null), "SMVJPEG");
});

test("container names", () => {
  assert.equal(containerLabel("mov,mp4,m4a,3gp,3g2,mj2", "mp4"), "MP4");
  assert.equal(containerLabel("mov,mp4,m4a,3gp,3g2,mj2", "mov"), "QuickTime (MOV)");
  assert.equal(containerLabel("mov,mp4,m4a,3gp,3g2,mj2", "m4a"), "MPEG-4 Audio (M4A)");
  assert.equal(containerLabel("matroska,webm", "mkv"), "Matroska (MKV)");
  assert.equal(containerLabel("matroska,webm", "webm"), "WebM");
  assert.equal(containerLabel("mxf", "mxf"), "MXF");
  assert.equal(containerLabel("dpx_pipe", "dpx"), "DPX");
  assert.equal(containerLabel("exr_pipe", "exr"), "EXR");
  assert.equal(containerLabel("image2", "tif"), "TIF");
  assert.equal(containerLabel("wav", "wav"), "WAV");
  assert.equal(containerLabel("somethingnew,other", "xyz"), "SOMETHINGNEW");
});

test("bit rates, frame rates and sample rates", () => {
  assert.equal(formatBitrate(4854), "4.9 Mb/s");
  assert.equal(formatBitrate(1264195), "1264.2 Mb/s");
  assert.equal(formatBitrate(256), "256 kb/s");
  assert.equal(formatFrameRate({ num: 24000, den: 1001 }), "23.976 fps");
  assert.equal(formatFrameRate({ num: 24, den: 1 }), "24 fps");
  assert.equal(formatFrameRate({ num: 30000, den: 1001 }), "29.97 fps");
  assert.equal(formatFrameRate({ num: 60000, den: 1001 }), "59.94 fps");
  assert.equal(formatDuration(30.56), "00:00:30.56");
  assert.equal(formatDuration(6600.12), "01:50:00.12");
  assert.equal(formatDuration(2), "00:00:02.00");
  assert.equal(formatDuration(0), "00:00:00.00");
  assert.equal(formatSampleRate(48000), "48 kHz");
  assert.equal(formatSampleRate(44100), "44.1 kHz");
});

test("channels, colour range, scan and GOP wording", () => {
  assert.equal(channelsLabel(6, "5.1"), "5.1 (6 channels)");
  assert.equal(channelsLabel(2, "stereo"), "Stereo (2 channels)");
  assert.equal(channelsLabel(1, "mono"), "Mono (1 channel)");
  assert.equal(channelsLabel(2, null), "(2 channels)");
  assert.equal(channelsLabel(null, null), null);
  assert.equal(colourRangeLabel("tv"), "Limited (tv)");
  assert.equal(colourRangeLabel("pc"), "Full (pc)");
  assert.equal(scanLabel("progressive"), "Progressive");
  assert.equal(scanLabel("tff"), "Interlaced (top field first)");
  assert.equal(
    gopLabel({ structure: "intra", keyframeInterval: 1, bFrames: false }),
    "Intra-frame (every frame is a keyframe)",
  );
  assert.equal(
    gopLabel({ structure: "long-gop", keyframeInterval: 48, bFrames: true }),
    "Long-GOP (B-frames, keyframe every 48 frames)",
  );
  assert.equal(
    gopLabel({ structure: "long-gop", keyframeInterval: null, bFrames: null }),
    "Long-GOP",
  );
});

test("pixel formats: bit depth, chroma and alpha come from the name", () => {
  const cases: [string, number | null, string | null, boolean][] = [
    ["yuv420p", 8, "4:2:0", false],
    ["yuvj420p", 8, "4:2:0", false],
    ["yuv422p10le", 10, "4:2:2", false],
    ["yuv420p10le", 10, "4:2:0", false],
    ["yuva444p12le", 12, "4:4:4", true],
    ["yuv444p16le", 16, "4:4:4", false],
    ["yuv411p", 8, "4:1:1", false],
    ["nv12", 8, "4:2:0", false],
    ["p010le", 10, "4:2:0", false],
    ["p216le", 16, "4:2:2", false],
    ["uyvy422", 8, "4:2:2", false],
    ["rgb24", 8, "RGB", false],
    ["bgr24", 8, "RGB", false],
    ["rgb48le", 16, "RGB", false],
    ["rgba", 8, "RGB", true],
    ["rgba64le", 16, "RGB", true],
    ["gbrp10le", 10, "RGB", false],
    ["gbrap12le", 12, "RGB", true],
    ["gbrpf32le", 32, "RGB", false],
    ["gbrapf32le", 32, "RGB", true],
    ["rgbaf16le", 16, "RGB", true],
    ["gray", 8, "4:0:0", false],
    ["gray16le", 16, "4:0:0", false],
    ["ya8", 8, "4:0:0", true],
    ["pal8", 8, null, false],
    ["x2rgb10le", 10, "RGB", false],
  ];
  for (const [name, bitDepth, chroma, alpha] of cases) {
    assert.deepEqual(pixelFormatFacts(name), { bitDepth, chroma, alpha }, name);
  }
  // Unknown: nothing is guessed.
  assert.deepEqual(pixelFormatFacts("somethingnew99"), {
    bitDepth: null,
    chroma: null,
    alpha: false,
  });
});

test("the media info schema accepts a full description and refuses a broken one", () => {
  const full = {
    container: "mov,mp4,m4a,3gp,3g2,mj2",
    durationFrames: 733,
    durationSeconds: 30.56,
    rate: { num: 24, den: 1 },
    startTimecode: null,
    reel: null,
    bitrateKbps: 4854,
    createdAt: null,
    encoder: "Lavf60.16.100",
    video: {
      codec: "h264",
      profile: "High",
      tag: "avc1",
      level: "4",
      width: 1920,
      height: 800,
      sar: "1:1",
      dar: "12:5",
      pixelFormat: "yuv420p",
      bitDepth: 8,
      chroma: "4:2:0",
      alpha: false,
      scan: "progressive",
      colour: { primaries: "bt709", transfer: "bt709", matrix: "bt709", range: "tv" },
      hdr: "none",
      bitrateKbps: 4560,
      gop: { structure: "long-gop", keyframeInterval: 250, bFrames: true },
    },
    audio: [
      {
        codec: "aac",
        profile: "LC",
        channels: 6,
        layout: "5.1",
        sampleRate: 48000,
        bitDepth: null,
        bitrateKbps: 256,
        language: "eng",
      },
    ],
    captions: [],
    camera: null,
    probedAt: "2026-12-02T08:00:00.000Z",
  };
  assert.equal(mediaInfoSchema.safeParse(full).success, true);
  assert.equal(mediaInfoSchema.safeParse({ ...full, container: 5 }).success, false);
  assert.equal(
    mediaInfoSchema.safeParse({ ...full, video: { ...full.video, scan: "weird" } }).success,
    false,
  );
});
