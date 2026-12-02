import assert from "node:assert/strict";
import {
  gopArgs,
  infoArgs,
  levelArgs,
  parseGop,
  parseLevel,
  parseMediaInfo,
} from "../src/main/media/details";

// The first three are real text from the bundled ffmpeg (6.1.1) opening real files
// (an H.264 MP4 with 5.1 audio, a ProRes 4444 XQ MOV with a timecode track, a ProRes
// HQ MOV with stereo audio). The rest follow ffmpeg's documented line shapes.
// Unit tests never run ffmpeg.

const NOW = "2026-12-02T08:00:00.000Z";

const H264_MP4 = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'file:Red One_AUDIO_STEM_TEST.mp4':
  Metadata:
    major_brand     : isom
    minor_version   : 512
    compatible_brands: isomiso2avc1mp41
    encoder         : Lavf60.16.100
  Duration: 00:00:30.56, start: 0.000000, bitrate: 4854 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x800 [SAR 1:1 DAR 12:5], 4560 kb/s, 24 fps, 24 tbr, 12288 tbn (default)
    Metadata:
      handler_name    : VideoHandler
      vendor_id       : [0][0][0][0]
      encoder         : Lavc60.31.102 libx264
  Stream #0:1[0x2](eng): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, 5.1, fltp, 256 kb/s (default)
    Metadata:
      handler_name    : SoundHandler
      vendor_id       : [0][0][0][0]
At least one output file must be specified
`;

const PRORES_4444XQ = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'file:VFX_019_000_plate.mov':
  Metadata:
    major_brand     : qt
    minor_version   : 512
    compatible_brands: qt
    creation_time   : 2025-03-13T22:42:47.000000Z
    encoder         : Blackmagic Design DaVinci Resolve Studio
  Duration: 00:00:02.50, start: 0.000000, bitrate: 1264201 kb/s
  Stream #0:0[0x1]: Video: prores (XQ) (ap4x / 0x78347061), yuva444p12le(bt709, progressive), 4096x1716, 1264195 kb/s, SAR 1:1 DAR 1024:429, 23.98 fps, 23.98 tbr, 24k tbn (default)
    Metadata:
      creation_time   : 2025-03-13T22:42:47.000000Z
      handler_name    : VideoHandler
      vendor_id       : appl
      encoder         : Apple ProRes 4444 XQ
      timecode        : 16:00:23:05
  Stream #0:1[0x2](eng): Data: none (tmcd / 0x64636D74), 0 kb/s (default)
    Metadata:
      creation_time   : 2025-03-13T22:42:47.000000Z
      handler_name    : TimeCodeHandler
      reel_name       : B034C015_230527U9
      timecode        : 16:00:23:05
At least one output file must be specified
`;

const PRORES_HQ = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'file:Robocop 2014 (nested) master.mov':
  Metadata:
    major_brand     : qt
    minor_version   : 512
    compatible_brands: qt
    encoder         : Lavf60.16.100
  Duration: 00:00:01.63, start: 0.000000, bitrate: 69372 kb/s
  Stream #0:0[0x1]: Video: prores (HQ) (apch / 0x68637061), yuv422p10le(bt709, progressive), 1280x536, 69165 kb/s, SAR 1:1 DAR 160:67, 23.98 fps, 23.98 tbr, 24k tbn (default)
    Metadata:
      handler_name    : VideoHandler
      vendor_id       : FFMP
      encoder         : Lavc60.31.102 prores_ks
      timecode        : 00:06:01:04
  Stream #0:1[0x2]: Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 190 kb/s (default)
    Metadata:
      handler_name    : SoundHandler
      vendor_id       : [0][0][0][0]
  Stream #0:2[0x3](eng): Data: none (tmcd / 0x64636D74), 0 kb/s
    Metadata:
      handler_name    : TimeCodeHandler
      timecode        : 00:06:01:04
At least one output file must be specified
`;

// ----- An H.264 MP4 with 5.1 audio -----
{
  const info = parseMediaInfo(H264_MP4, NOW);
  assert.ok(info);
  assert.equal(info.container, "mov,mp4,m4a,3gp,3g2,mj2");
  assert.equal(info.durationSeconds, 30.56);
  assert.deepEqual(info.rate, { num: 24, den: 1 });
  assert.equal(info.durationFrames, 733);
  assert.equal(info.bitrateKbps, 4854);
  assert.equal(info.encoder, "Lavf60.16.100");
  assert.equal(info.createdAt, null);
  assert.equal(info.startTimecode, null);
  assert.equal(info.reel, null);
  assert.equal(info.probedAt, NOW);
  assert.deepEqual(info.video, {
    codec: "h264",
    profile: "High",
    tag: "avc1",
    level: null, // read separately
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
    gop: null, // read separately
  });
  assert.deepEqual(info.audio, [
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
  ]);
  assert.deepEqual(info.captions, []);
}

// ----- ProRes 4444 XQ with alpha, a timecode track and a reel name -----
{
  const info = parseMediaInfo(PRORES_4444XQ, NOW);
  assert.ok(info?.video);
  assert.equal(info.video.codec, "prores");
  assert.equal(info.video.profile, "XQ");
  assert.equal(info.video.tag, "ap4x");
  assert.equal(info.video.pixelFormat, "yuva444p12le");
  assert.equal(info.video.bitDepth, 12);
  assert.equal(info.video.chroma, "4:4:4");
  assert.equal(info.video.alpha, true);
  assert.equal(info.video.width, 4096);
  assert.equal(info.video.height, 1716);
  assert.equal(info.video.dar, "1024:429");
  assert.equal(info.video.colour.range, null); // not stated: not guessed
  assert.equal(info.video.colour.matrix, "bt709");
  assert.deepEqual(info.rate, { num: 24000, den: 1001 }); // "23.98 fps" is 23.976 exactly
  assert.equal(info.durationFrames, 60);
  assert.equal(info.startTimecode, "16:00:23:05");
  assert.equal(info.reel, "B034C015_230527U9");
  assert.equal(info.createdAt, "2025-03-13T22:42:47.000000Z");
  assert.equal(info.encoder, "Blackmagic Design DaVinci Resolve Studio");
  assert.deepEqual(info.audio, []);
}

// ----- ProRes HQ with stereo audio and a timecode on the video stream -----
{
  const info = parseMediaInfo(PRORES_HQ, NOW);
  assert.ok(info?.video);
  assert.equal(info.video.tag, "apch");
  assert.equal(info.video.chroma, "4:2:2");
  assert.equal(info.video.bitDepth, 10);
  assert.equal(info.startTimecode, "00:06:01:04");
  assert.equal(info.reel, null);
  assert.equal(info.audio[0]?.layout, "stereo");
  assert.equal(info.audio[0]?.channels, 2);
  assert.equal(info.audio[0]?.bitrateKbps, 190);
}

// ----- A DPX frame: no duration, RGB 16-bit -----
{
  const info = parseMediaInfo(
    `Input #0, dpx_pipe, from 'file:plate.0003.dpx':
  Duration: N/A, bitrate: N/A
  Stream #0:0: Video: dpx, rgb48le, 4096x2160, 25 fps, 25 tbr, 25 tbn
At least one output file must be specified
`,
    NOW,
  );
  assert.ok(info?.video);
  assert.equal(info.container, "dpx_pipe");
  assert.equal(info.durationSeconds, null);
  assert.equal(info.durationFrames, null);
  assert.equal(info.bitrateKbps, null);
  assert.equal(info.video.codec, "dpx");
  assert.equal(info.video.profile, null);
  assert.equal(info.video.bitDepth, 16);
  assert.equal(info.video.chroma, "RGB");
  assert.equal(info.video.sar, null);
  assert.deepEqual(info.rate, { num: 25, den: 1 });
}

// ----- A WAV: audio only, PCM bit depth from the codec, no frame rate -----
{
  const info = parseMediaInfo(
    `Input #0, wav, from 'file:tone.wav':
  Duration: 00:00:02.00, bitrate: 2304 kb/s
  Stream #0:0: Audio: pcm_s24le ([1][0][0][0] / 0x0001), 48000 Hz, 2 channels, s32, 2304 kb/s
`,
    NOW,
  );
  assert.ok(info);
  assert.equal(info.video, null);
  assert.equal(info.rate, null);
  assert.equal(info.durationFrames, null);
  assert.equal(info.durationSeconds, 2);
  assert.deepEqual(info.audio, [
    {
      codec: "pcm_s24le",
      profile: null,
      channels: 2,
      layout: null,
      sampleRate: 48000,
      bitDepth: 24,
      bitrateKbps: 2304,
      language: null,
    },
  ]);
}

// ----- FLAC states its bit depth in the sample format -----
{
  const info = parseMediaInfo(
    `Input #0, flac, from 'file:a.flac':
  Duration: 00:03:00.00, start: 0.000000, bitrate: 900 kb/s
  Stream #0:0: Audio: flac, 44100 Hz, stereo, s32 (24 bit)
`,
    NOW,
  );
  assert.equal(info?.audio[0]?.bitDepth, 24);
  assert.equal(info?.audio[0]?.sampleRate, 44100);
}

// ----- HDR10 HEVC, with a subtitle track and a cover picture that isn't the video -----
{
  const info = parseMediaInfo(
    `Input #0, matroska,webm, from 'file:film.mkv':
  Duration: 01:50:00.12, start: 0.000000, bitrate: 20000 kb/s
  Stream #0:0: Video: mjpeg (Baseline), yuvj420p(pc, bt470bg/unknown/unknown), 600x900 [SAR 1:1 DAR 2:3], 90k tbr, 90k tbn (attached pic)
  Stream #0:1(eng): Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160 [SAR 1:1 DAR 16:9], 23.98 fps, 23.98 tbr, 1k tbn (default)
  Stream #0:2(eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
  Stream #0:3(fre): Subtitle: subrip (default)
`,
    NOW,
  );
  assert.ok(info?.video);
  assert.equal(info.container, "matroska,webm");
  assert.equal(info.video.codec, "hevc");
  assert.equal(info.video.profile, "Main 10");
  assert.equal(info.video.bitDepth, 10);
  assert.equal(info.video.hdr, "HDR10");
  assert.equal(info.video.colour.matrix, "bt2020nc");
  assert.equal(info.video.colour.primaries, "bt2020");
  assert.equal(info.video.colour.transfer, "smpte2084");
  assert.equal(info.video.colour.range, "tv");
  assert.equal(info.audio[0]?.channels, 6);
  assert.equal(info.audio[0]?.layout, "5.1(side)");
  assert.equal(info.audio[0]?.language, "eng");
  assert.deepEqual(info.captions, [{ format: "subrip", language: "fre" }]);
  assert.equal(info.durationFrames, Math.round(6600.12 * (24000 / 1001)));
}

// ----- Interlaced and drop-frame -----
{
  const info = parseMediaInfo(
    `Input #0, mxf, from 'file:ntsc.mxf':
  Metadata:
    timecode        : 01:00:00;00
  Duration: 00:00:10.01, start: 0.000000, bitrate: 50000 kb/s
  Stream #0:0: Video: mpeg2video (4:2:2), yuv422p(tv, smpte170m, top first), 720x486 [SAR 10:11 DAR 15:11], 50000 kb/s, 29.97 fps, 29.97 tbr, 29.97 tbn
`,
    NOW,
  );
  assert.ok(info?.video);
  assert.deepEqual(info.rate, { num: 30000, den: 1001 });
  assert.equal(info.startTimecode, "01:00:00;00"); // container-level timecode is used when no stream has one
  assert.equal(info.video.profile, "4:2:2");
  assert.equal(info.video.sar, "10:11");
}

// ----- Not a description of a file -----
assert.equal(parseMediaInfo("", NOW), null);
assert.equal(parseMediaInfo("file:nope.mov: No such file or directory\n", NOW), null);
assert.equal(parseMediaInfo("Invalid data found when processing input\n", NOW), null);

// ----- The level, from one frame's header -----
assert.equal(
  parseLevel(
    "[trace_headers @ 0000024d9d4a5740] 24          level_idc                                            00101000 = 40",
    "h264",
  ),
  "4",
);
assert.equal(parseLevel("[trace_headers @ 0x1] 24 level_idc 00101001 = 41", "h264"), "4.1");
assert.equal(parseLevel("[trace_headers @ 0x1] 24 level_idc 00110011 = 51", "h264"), "5.1");
assert.equal(parseLevel("[trace_headers @ 0x1] 24 level_idc 00001001 = 9", "h264"), "1b");
assert.equal(parseLevel("[trace_headers @ 0x1] 3 general_level_idc 01111000 = 120", "hevc"), "4");
assert.equal(parseLevel("[trace_headers @ 0x1] 3 general_level_idc 01111011 = 123", "hevc"), "4.1");
assert.equal(parseLevel("[trace_headers @ 0x1] 3 general_level_idc 10011100 = 156", "hevc"), "5.2");
assert.equal(parseLevel("nothing useful here", "h264"), null);
assert.equal(parseLevel("level_idc 01 = 40", "prores"), null);
// A level that isn't a plain number is not made up.
assert.equal(parseLevel("level_idc 0 = 0", "h264"), null);

// ----- How frames depend on each other -----
const frame = (n: number, key: boolean, type: string) =>
  `[Parsed_showinfo_0 @ 0000024d9d4a5740] n:${String(n).padStart(4)} pts:${n * 512} pts_time:${n / 24} duration:512 fmt:yuv420p sar:1/1 s:1920x800 i:P iskey:${key ? 1 : 0} type:${type} checksum:00000000 plane_checksum:[00000000 00000000 00000000] mean:[16 128 128] stdev:[0.0 0.0 0.0]`;
{
  // I B B B P B B B P ... with a key frame at 0 and again at 48.
  const types = "IBBBPBBBP".repeat(6).split("");
  const lines = types.map((t, i) =>
    frame(i, i === 0 || i === 48, i === 0 || i === 48 ? "I" : t === "I" ? "P" : t),
  );
  assert.deepEqual(parseGop(lines.join("\n")), {
    structure: "long-gop",
    keyframeInterval: 48,
    bFrames: true,
  });
}
{
  const intra = parseGop(
    [frame(0, true, "I"), frame(1, true, "I"), frame(2, true, "I")].join("\n"),
  );
  assert.deepEqual(intra, { structure: "intra", keyframeInterval: 1, bFrames: false });
}
{
  // One key frame in what was read: the interval isn't known, only that frames depend on others.
  const gop = parseGop(
    [frame(0, true, "I"), frame(1, false, "P"), frame(2, false, "P")].join("\n"),
  );
  assert.deepEqual(gop, { structure: "long-gop", keyframeInterval: null, bFrames: false });
}
assert.equal(parseGop(frame(0, true, "I")), null);
assert.equal(parseGop("no frame lines"), null);

// ----- Arguments: arrays, whitelisted protocols, the file named as a file -----
for (const args of [
  infoArgs("F:\\a b\\x;rm -rf.mov"),
  levelArgs("F:\\a b\\x.mov"),
  gopArgs("F:\\a b\\x.mov"),
]) {
  assert.ok(Array.isArray(args));
  const i = args.indexOf("-protocol_whitelist");
  assert.ok(i >= 0 && args[i + 1] === "file,pipe");
  const input = args[args.indexOf("-i") + 1];
  assert.ok(input?.startsWith("file:"));
  assert.ok(args.includes("-nostdin"));
}
assert.equal(infoArgs("C:\\x.mov")[infoArgs("C:\\x.mov").indexOf("-i") + 1], "file:C:\\x.mov");
assert.ok(levelArgs("x").includes("trace_headers"));
assert.ok(gopArgs("x").includes("showinfo"));
assert.equal(gopArgs("x")[gopArgs("x").indexOf("-frames:v") + 1], "120");

console.log("details tests passed");
