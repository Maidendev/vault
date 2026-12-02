import assert from "node:assert/strict";
import { canPlayNatively, hdrTransferOf, parseFfmpegInfo } from "../src/main/media/probe";

// Real text from the bundled ffmpeg (6.1.1) opening real files. Unit tests never run ffmpeg.

const PRORES = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'prores.mov':
  Duration: 00:00:03.00, start: 0.000000, bitrate: 61479 kb/s
  Stream #0:0[0x1]: Video: prores (HQ) (apch / 0x68637061), yuv422p10le(progressive), 1920x1080, 60767 kb/s, SAR 1:1 DAR 16:9, 24 fps, 24 tbr, 12288 tbn (default)
  Stream #0:1[0x2]: Audio: pcm_s16le (sowt / 0x74776F73), 44100 Hz, mono, s16, 705 kb/s (default)`;

const DNXHR = `Input #0, mxf, from 'dnxhr.mxf':
  Duration: 00:00:03.00, start: 0.000000, bitrate: 176373 kb/s
  Stream #0:0: Video: dnxhd (DNXHR HQ), yuv422p(tv, bt709/unknown/unknown, progressive), 1920x1080, SAR 1:1 DAR 16:9, 24 fps, 24 tbr, 24 tbn`;

const HEVC = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'hevc.mp4':
  Duration: 00:00:03.00, start: 0.000000, bitrate: 4436 kb/s
  Stream #0:0[0x1](und): Video: hevc (Main) (hev1 / 0x31766568), yuv420p(tv, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 4425 kb/s, 24 fps, 24 tbr, 12288 tbn (default)`;

const HDR = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'hdr.mp4':
  Duration: 00:00:02.00, start: 0.000000, bitrate: 1999 kb/s
  Stream #0:0[0x1](und): Video: hevc (Main 10) (hev1 / 0x31766568), yuv420p10le(tv, bt2020nc/bt2020/smpte2084, progressive), 1280x720 [SAR 1:1 DAR 16:9], 1907 kb/s, 24 fps, 24 tbr, 12288 tbn (default)
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, mono, fltp, 69 kb/s (default)`;

const H264 = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'h264.mp4':
  Duration: 00:00:02.00, start: 0.000000, bitrate: 2750 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(progressive), 1280x720 [SAR 1:1 DAR 16:9], 2667 kb/s, 24 fps, 24 tbr, 12288 tbn (default)
  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, mono, fltp, 69 kb/s (default)`;

const H264_10BIT = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'h264_10bit.mp4':
  Duration: 00:00:02.00, start: 0.000000, bitrate: 2941 kb/s
  Stream #0:0[0x1](und): Video: h264 (High 4:2:2) (avc1 / 0x31637661), yuv422p10le(progressive), 1280x720 [SAR 1:1 DAR 16:9], 2935 kb/s, 24 fps, 24 tbr, 12288 tbn (default)`;

const H264_EAC3 = `Input #0, matroska,webm, from 'film.mkv':
  Duration: 01:42:07.52, start: 0.000000, bitrate: 9000 kb/s
  Stream #0:0: Video: h264 (High), yuv420p(tv, bt709, progressive), 1920x800 [SAR 1:1 DAR 12:5], 23.98 fps, 23.98 tbr, 1k tbn (default)
  Stream #0:1(eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)
  Stream #0:2(eng): Subtitle: subrip (default)`;

const WAV = `Input #0, wav, from 'tone.wav':
  Duration: 00:00:02.00, bitrate: 705 kb/s
  Stream #0:0: Audio: pcm_s16le ([1][0][0][0] / 0x0001), 44100 Hz, 1 channels, s16, 705 kb/s`;

const DPX = `Input #0, dpx_pipe, from 'plate.0001.dpx':
  Duration: N/A, bitrate: N/A
  Stream #0:0: Video: dpx, rgb48le(gbr/unknown/linear), 1920x1080 [SAR 1:1 DAR 16:9], 25 fps, 25 tbr, 25 tbn`;

const MP3_WITH_COVER = `Input #0, mp3, from 'song.mp3':
  Duration: 00:03:30.12, start: 0.025057, bitrate: 320 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s
  Stream #0:1: Video: mjpeg (Baseline), yuvj420p(pc, bt470bg/unknown/unknown), 600x600 [SAR 72:72 DAR 1:1], 90k tbr, 90k tbn (attached pic)`;

function parsed(text: string) {
  const info = parseFfmpegInfo(text);
  assert.ok(info, "should parse");
  return info;
}

// --- reading what's inside ---------------------------------------------------
const prores = parsed(PRORES);
assert.equal(prores.durationSeconds, 3);
assert.equal(prores.video?.codec, "prores");
assert.equal(prores.video?.pixelFormat, "yuv422p10le");
assert.equal(prores.video?.width, 1920);
assert.equal(prores.video?.height, 1080);
assert.equal(prores.audio?.codec, "pcm_s16le");

const dnxhr = parsed(DNXHR);
assert.equal(dnxhr.video?.codec, "dnxhd");
assert.equal(dnxhr.video?.pixelFormat, "yuv422p");
assert.equal(dnxhr.video?.colorMatrix, "bt709");
assert.equal(dnxhr.video?.colorTransfer, null, "unknown is not a value");
assert.equal(dnxhr.audio, null);

const hdr = parsed(HDR);
assert.equal(hdr.video?.pixelFormat, "yuv420p10le");
assert.equal(hdr.video?.colorMatrix, "bt2020nc");
assert.equal(hdr.video?.colorPrimaries, "bt2020");
assert.equal(hdr.video?.colorTransfer, "smpte2084");
assert.equal(hdr.video?.width, 1280);

const film = parsed(H264_EAC3);
assert.equal(film.durationSeconds, 1 * 3600 + 42 * 60 + 7.52);
assert.equal(film.video?.colorMatrix, "bt709", "one tag means all three");
assert.equal(film.audio?.codec, "eac3");

const dpx = parsed(DPX);
assert.equal(dpx.durationSeconds, null, "Duration: N/A");
assert.equal(dpx.video?.codec, "dpx");
assert.equal(dpx.video?.pixelFormat, "rgb48le");

// Cover art is not the picture: this is an audio file.
const song = parsed(MP3_WITH_COVER);
assert.equal(song.video, null);
assert.equal(song.audio?.codec, "mp3");

// Text that isn't a description of a file is "unknown", never a guess.
assert.equal(parseFfmpegInfo(""), null);
assert.equal(parseFfmpegInfo("prores.mov: Invalid data found when processing input"), null);
assert.equal(parseFfmpegInfo("Input #0, mov, from 'x.mov':\n  Duration: N/A\n")?.video, null);

// --- play as it is, or through a proxy --------------------------------------
// Plays as it is: 8-bit 4:2:0 H.264 with AAC (or no sound) in an MP4/MOV.
assert.equal(canPlayNatively("mp4", parsed(H264)), true);
assert.equal(canPlayNatively("mov", parsed(H264)), true);
assert.equal(canPlayNatively("m4v", parsed(H264)), true);
// A container Chromium doesn't read, even with a codec it does.
assert.equal(canPlayNatively("avi", parsed(H264)), false);
assert.equal(canPlayNatively("mxf", parsed(H264)), false);
assert.equal(canPlayNatively("ts", parsed(H264)), false);
// Every one of these needs a proxy.
assert.equal(canPlayNatively("mov", prores), false, "ProRes");
assert.equal(canPlayNatively("mxf", dnxhr), false, "DNxHR");
assert.equal(canPlayNatively("mp4", parsed(HEVC)), false, "HEVC");
assert.equal(canPlayNatively("mp4", hdr), false, "HEVC 10-bit HDR");
assert.equal(canPlayNatively("mp4", parsed(H264_10BIT)), false, "H.264 4:2:2 10-bit");
assert.equal(canPlayNatively("mkv", film), false, "E-AC-3 sound would play silent");
assert.equal(canPlayNatively("dpx", dpx), false, "a still frame");

// Sound files.
assert.equal(canPlayNatively("wav", parsed(WAV)), true);
assert.equal(canPlayNatively("mp3", song), true);
assert.equal(
  canPlayNatively("aif", { durationSeconds: 1, video: null, audio: { codec: "pcm_s16be" } }),
  false,
);
assert.equal(
  canPlayNatively("m4a", { durationSeconds: 1, video: null, audio: { codec: "alac" } }),
  false,
);
assert.equal(
  canPlayNatively("wav", { durationSeconds: 1, video: null, audio: { codec: "pcm_f64le" } }),
  false,
);
assert.equal(canPlayNatively("xyz", { durationSeconds: 1, video: null, audio: null }), false);

// --- HDR --------------------------------------------------------------------
assert.equal(hdrTransferOf(hdr), "smpte2084");
assert.equal(
  hdrTransferOf({
    durationSeconds: 1,
    video: {
      codec: "hevc",
      pixelFormat: "yuv420p10le",
      width: 3840,
      height: 2160,
      colorMatrix: "bt2020nc",
      colorPrimaries: "bt2020",
      colorTransfer: "arib-std-b67",
    },
    audio: null,
  }),
  "arib-std-b67",
);
assert.equal(hdrTransferOf(prores), null);
assert.equal(hdrTransferOf(dpx), null, "linear is not HDR video");
assert.equal(hdrTransferOf(song), null);
