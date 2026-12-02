import type { Rate } from "./schemas/time";
import { fpsOf } from "./time/rational";

// How the Details panel words what a file contains: "H.264/AVC (High)", "5.1 (6
// channels)", "4.6 Mb/s". Pure and shared by every app. The values come from the
// probe (schemas/media.ts); nothing here reads a file.

const VIDEO_CODECS: Record<string, string> = {
  h264: "H.264/AVC",
  hevc: "H.265/HEVC",
  prores: "Apple ProRes",
  dnxhd: "DNxHD / DNxHR",
  mpeg2video: "MPEG-2",
  mpeg4: "MPEG-4 Part 2",
  mpeg1video: "MPEG-1",
  vp8: "VP8",
  vp9: "VP9",
  av1: "AV1",
  mjpeg: "Motion JPEG",
  jpeg2000: "JPEG 2000",
  cfhd: "GoPro CineForm",
  dvvideo: "DV",
  ffv1: "FFV1",
  v210: "Uncompressed 10-bit 4:2:2",
  rawvideo: "Uncompressed",
  dpx: "DPX",
  exr: "OpenEXR",
  tiff: "TIFF",
  png: "PNG",
  bmp: "BMP",
  gif: "GIF",
  webp: "WebP",
  jpegxl: "JPEG XL",
  targa: "TGA",
  hap: "HAP",
  wmv3: "Windows Media Video 9",
  theora: "Theora",
};

const AUDIO_CODECS: Record<string, string> = {
  aac: "AAC",
  ac3: "Dolby Digital (AC-3)",
  eac3: "Dolby Digital Plus (E-AC-3)",
  truehd: "Dolby TrueHD",
  dts: "DTS",
  mp2: "MP2",
  mp3: "MP3",
  opus: "Opus",
  vorbis: "Vorbis",
  flac: "FLAC",
  alac: "Apple Lossless (ALAC)",
  wmav2: "Windows Media Audio",
  pcm_s16le: "PCM 16-bit",
  pcm_s16be: "PCM 16-bit (big-endian)",
  pcm_s24le: "PCM 24-bit",
  pcm_s24be: "PCM 24-bit (big-endian)",
  pcm_s32le: "PCM 32-bit",
  pcm_f32le: "PCM 32-bit float",
  pcm_f64le: "PCM 64-bit float",
  pcm_u8: "PCM 8-bit",
};

/** ProRes is named by its tag, because ffmpeg's own profile text varies ("HQ", "XQ", "4444"). */
const PRORES_TAGS: Record<string, string> = {
  apco: "422 Proxy",
  apcs: "422 LT",
  apcn: "422",
  apch: "422 HQ",
  ap4h: "4444",
  ap4x: "4444 XQ",
};

/** "H.264/AVC (High)", "Apple ProRes (4444 XQ)", "AAC (LC)". `kind` picks the name list. */
export function codecLabel(
  kind: "video" | "audio",
  codec: string,
  profile: string | null,
  tag: string | null = null,
): string {
  const names = kind === "video" ? VIDEO_CODECS : AUDIO_CODECS;
  const name = names[codec] ?? codec.toUpperCase();
  const detail = codec === "prores" && tag && PRORES_TAGS[tag] ? PRORES_TAGS[tag] : profile;
  return detail ? `${name} (${detail})` : name;
}

/** The container as people name it. `ext` is the file's extension without the dot, lowercase. */
export function containerLabel(container: string, ext: string): string {
  const formats = container.split(",");
  const has = (name: string) => formats.includes(name);
  if (has("mov")) {
    if (ext === "mov" || ext === "qt") return "QuickTime (MOV)";
    if (ext === "m4a") return "MPEG-4 Audio (M4A)";
    if (ext === "m4v") return "MP4 (M4V)";
    if (ext === "3gp") return "3GP";
    return "MP4";
  }
  if (has("matroska")) return ext === "webm" ? "WebM" : "Matroska (MKV)";
  if (has("mxf")) return "MXF";
  if (has("avi")) return "AVI";
  if (has("mpegts")) return "MPEG-TS";
  if (has("mpeg")) return "MPEG-PS";
  if (has("wav") || has("w64")) return "WAV";
  if (has("aiff")) return "AIFF";
  if (has("flac")) return "FLAC";
  if (has("mp3")) return "MP3";
  if (has("ogg")) return "Ogg";
  if (has("flv")) return "FLV";
  if (has("gif")) return "GIF";
  const image = /^(\w+)_pipe$/.exec(container);
  if (image?.[1]) return image[1].toUpperCase();
  if (has("image2")) return ext ? ext.toUpperCase() : "Image";
  return (formats[0] ?? container).toUpperCase();
}

/** kb/s as "4560 kb/s" below 1000 and "4.6 Mb/s" above, one decimal. */
export function formatBitrate(kbps: number): string {
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(1)} Mb/s`;
  return `${Math.round(kbps)} kb/s`;
}

/** 30.56 → "00:00:30.56", 6600.12 → "01:50:00.12": hundredths of a second, for files with no frame rate. */
export function formatDuration(seconds: number): string {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(hundredths / 360_000);
  const m = Math.floor(hundredths / 6_000) % 60;
  const s = Math.floor(hundredths / 100) % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(hundredths % 100)}`;
}

/** 23.976, 24, 29.97: up to three decimals, no trailing zeros. */
export function formatFrameRate(rate: Rate): string {
  return `${Number(fpsOf(rate).toFixed(3))} fps`;
}

/** 48000 → "48 kHz", 44100 → "44.1 kHz". */
export function formatSampleRate(hz: number): string {
  return `${Number((hz / 1000).toFixed(1))} kHz`;
}

/** "5.1 (6 channels)", "Stereo (2 channels)", "Mono (1 channel)"; null when nothing is known. */
export function channelsLabel(channels: number | null, layout: string | null): string | null {
  if (channels === null && layout === null) return null;
  const count =
    channels === null ? "" : ` (${channels} ${channels === 1 ? "channel" : "channels"})`;
  const name = layout === null ? "" : layout.charAt(0).toUpperCase() + layout.slice(1);
  return `${name}${count}`.trim();
}

/** "tv" → "Limited (tv)", "pc" → "Full (pc)". */
export function colourRangeLabel(range: string): string {
  if (range === "tv") return "Limited (tv)";
  if (range === "pc") return "Full (pc)";
  return range;
}

export function scanLabel(scan: "progressive" | "tff" | "bff"): string {
  if (scan === "progressive") return "Progressive";
  return scan === "tff" ? "Interlaced (top field first)" : "Interlaced (bottom field first)";
}

/** "Intra-frame", "Long-GOP (B-frames, keyframe every 48 frames)". */
export function gopLabel(gop: {
  structure: "intra" | "long-gop";
  keyframeInterval: number | null;
  bFrames: boolean | null;
}): string {
  if (gop.structure === "intra") return "Intra-frame (every frame is a keyframe)";
  const notes = [
    gop.bFrames === true ? "B-frames" : gop.bFrames === false ? "no B-frames" : null,
    gop.keyframeInterval === null ? null : `keyframe every ${gop.keyframeInterval} frames`,
  ].filter((n): n is string => n !== null);
  return notes.length > 0 ? `Long-GOP (${notes.join(", ")})` : "Long-GOP";
}

export interface PixelFormatFacts {
  /** Bits per colour sample (8, 10, 12, 16; 32 for float). */
  bitDepth: number | null;
  /** "4:2:0", "4:2:2", "4:4:4", "4:1:1", "4:1:0", "4:0:0" (monochrome) or "RGB". */
  chroma: string | null;
  alpha: boolean;
}

const SUBSAMPLING: Record<string, string> = {
  "420": "4:2:0",
  "422": "4:2:2",
  "444": "4:4:4",
  "411": "4:1:1",
  "410": "4:1:0",
};

/**
 * A pixel format's facts, read from its ffmpeg name ("yuv422p10le", "rgb48le",
 * "gbrapf32le"). A name that isn't recognised gives nulls, never a guess.
 */
export function pixelFormatFacts(pixelFormat: string): PixelFormatFacts {
  const p = pixelFormat.toLowerCase();
  const facts = (bitDepth: number | null, chroma: string | null, alpha = false) => ({
    bitDepth,
    chroma,
    alpha,
  });

  // Planar YUV: yuv420p, yuvj420p, yuva444p12le.
  let m = /^yuv(a|j)?(\d{3})p(\d{1,2})?(?:le|be)?$/.exec(p);
  if (m) return facts(m[3] ? Number(m[3]) : 8, SUBSAMPLING[m[2] ?? ""] ?? null, m[1] === "a");

  // Semi-planar: nv12, nv16, p010le, p216le.
  m = /^nv(12|21)$/.exec(p);
  if (m) return facts(8, "4:2:0");
  if (p === "nv16") return facts(8, "4:2:2");
  if (p === "nv24" || p === "nv42") return facts(8, "4:4:4");
  m = /^p([024])1([026])(?:le|be)$/.exec(p);
  if (m) {
    const chroma = { "0": "4:2:0", "2": "4:2:2", "4": "4:4:4" }[m[1] ?? ""] ?? null;
    return facts(10 + Number(m[2]), chroma);
  }

  // Packed YUV.
  if (/^(yuyv422|uyvy422|yvyu422)$/.test(p)) return facts(8, "4:2:2");
  if (p === "uyyvyy411") return facts(8, "4:1:1");

  // Planar RGB (what EXR and some DPX decode to): gbrp, gbrap10le, gbrpf32le.
  m = /^gbr(a)?p(?:f(\d{2})|(\d{1,2}))?(?:le|be)?$/.exec(p);
  if (m) return facts(m[2] ? Number(m[2]) : m[3] ? Number(m[3]) : 8, "RGB", m[1] === "a");

  // Packed RGB with a float or wide sample: rgbaf16le, rgbf32le, rgb48le, rgba64le.
  m = /^(?:rgb|bgr)(a)?f(16|32)(?:le|be)?$/.exec(p);
  if (m) return facts(Number(m[2]), "RGB", m[1] === "a");
  m = /^(rgb|bgr)(24|48)(?:le|be)?$/.exec(p);
  if (m) return facts(m[2] === "48" ? 16 : 8, "RGB");
  m = /^(?:rgba|bgra|argb|abgr)(64)?(?:le|be)?$/.exec(p);
  if (m) return facts(m[1] ? 16 : 8, "RGB", true);
  if (/^(rgb0|bgr0|0rgb|0bgr)$/.test(p)) return facts(8, "RGB");
  m = /^x2(?:rgb|bgr)(10)(?:le|be)$/.exec(p);
  if (m) return facts(10, "RGB");

  // Greyscale, with or without alpha.
  m = /^gray(?:f(32)|(\d{2}))?(?:le|be)?$/.exec(p);
  if (m) return facts(m[1] ? 32 : m[2] ? Number(m[2]) : 8, "4:0:0");
  m = /^ya(8|16)(?:le|be)?$/.exec(p);
  if (m) return facts(Number(m[1]), "4:0:0", true);

  if (p === "pal8") return facts(8, null);
  return facts(null, null);
}
