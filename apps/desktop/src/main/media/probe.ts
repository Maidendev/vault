import { z } from "zod";

// What's inside a media file, read from the text ffmpeg prints when it opens
// one ("Input #0 … Stream #0:0: Video: prores …"). The bundled build has no
// ffprobe, and this is all the preview needs: is the file one the window can
// play as it is, how long is it, and is it HDR. Parsing is pure and tested
// against real ffmpeg output; running ffmpeg is in playback.ts.
//
// The text isn't a stable format: anything that doesn't parse gives "unknown"
// and the file takes the safe road (a proxy), never a guess that it plays.

export const probeInfoSchema = z.object({
  durationSeconds: z.number().min(0).nullable(),
  video: z
    .object({
      codec: z.string().min(1),
      pixelFormat: z.string().nullable(),
      width: z.number().int().positive().nullable(),
      height: z.number().int().positive().nullable(),
      colorMatrix: z.string().nullable(),
      colorPrimaries: z.string().nullable(),
      colorTransfer: z.string().nullable(),
    })
    .nullable(),
  /** The first audio stream, the one the window would play. */
  audio: z.object({ codec: z.string().min(1) }).nullable(),
});
export type ProbeInfo = z.infer<typeof probeInfoSchema>;

/** Splits on commas that aren't inside (…) or […]. */
export function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(" || ch === "[") depth += 1;
    if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim() !== "") parts.push(current.trim());
  return parts;
}

const STREAM_LINE =
  /^\s*Stream #\d+:\d+[^:]*: (Video|Audio|Subtitle|Data|Attachment): ([A-Za-z0-9_]+)(.*)$/;
const DURATION = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;
const SIZE = /^(\d{2,5})x(\d{2,5})/;

function parseVideo(codec: string, rest: string): NonNullable<ProbeInfo["video"]> {
  // " (HQ) (apch / 0x68637061), yuv422p10le(tv, bt709/bt709/bt709, progressive), 1920x1080, …"
  const parts = topLevelParts(rest.replace(/^,?\s*/, "")).filter((p) => p !== "");
  const formatPart = parts.find((p) => !p.startsWith("(") && !SIZE.test(p));
  let pixelFormat: string | null = null;
  let colour: string | null = null;
  if (formatPart) {
    const open = formatPart.indexOf("(");
    pixelFormat = (open >= 0 ? formatPart.slice(0, open) : formatPart).trim() || null;
    if (open >= 0) {
      const inner = formatPart.slice(open + 1, formatPart.lastIndexOf(")"));
      colour =
        inner
          .split(",")
          .map((p) => p.trim())
          .find(
            (p) => p !== "" && !["tv", "pc", "progressive", "tt", "bb", "tb", "bt"].includes(p),
          ) ?? null;
    }
  }
  // One tag means all three are the same; otherwise matrix/primaries/transfer.
  const tags = colour?.split("/") ?? [];
  const [matrix, primaries, transfer] =
    tags.length === 3 ? tags : colour ? [colour, colour, colour] : [null, null, null];
  const known = (tag: string | null | undefined) => (!tag || tag === "unknown" ? null : tag);

  let width: number | null = null;
  let height: number | null = null;
  for (const part of parts) {
    const size = SIZE.exec(part);
    if (size) {
      width = Number.parseInt(size[1] ?? "", 10);
      height = Number.parseInt(size[2] ?? "", 10);
      break;
    }
  }
  return {
    codec,
    pixelFormat,
    width,
    height,
    colorMatrix: known(matrix),
    colorPrimaries: known(primaries),
    colorTransfer: known(transfer),
  };
}

/** Reads ffmpeg's description of a file; null if the text isn't a description of a readable file. */
export function parseFfmpegInfo(text: string): ProbeInfo | null {
  if (!/^Input #0,/m.test(text)) return null;

  let durationSeconds: number | null = null;
  const duration = DURATION.exec(text);
  if (duration) {
    durationSeconds =
      Number.parseInt(duration[1] ?? "0", 10) * 3600 +
      Number.parseInt(duration[2] ?? "0", 10) * 60 +
      Number.parseFloat(duration[3] ?? "0");
  }

  let video: ProbeInfo["video"] = null;
  let audio: ProbeInfo["audio"] = null;
  for (const line of text.split(/\r?\n/)) {
    const stream = STREAM_LINE.exec(line);
    if (!stream) continue;
    const [, type, codec = "", rest = ""] = stream;
    if (type === "Video" && video === null && !rest.includes("(attached pic)")) {
      video = parseVideo(codec, rest);
    } else if (type === "Audio" && audio === null) {
      audio = { codec };
    }
  }

  const parsed = probeInfoSchema.safeParse({ durationSeconds, video, audio });
  return parsed.success ? parsed.data : null;
}

// What Chromium (the window) plays without help. Deliberately narrow: a file inside
// this list plays; anything else goes through the proxy, which always works.
const NATIVE_VIDEO_CONTAINERS = new Set(["mp4", "m4v", "mov", "webm", "mkv"]);
const NATIVE_VIDEO_CODECS = new Set(["h264", "vp8", "vp9", "av1"]);
/** 8-bit 4:2:0 only: 10-bit and 4:2:2 H.264 ("High 10", "High 4:2:2") fail or stutter on many machines. */
const NATIVE_H264_PIXEL_FORMATS = new Set(["yuv420p", "yuvj420p"]);
const NATIVE_AUDIO_CODECS = new Set(["aac", "mp3", "opus", "vorbis", "flac"]);
const NATIVE_AUDIO_FILE_CONTAINERS = new Set(["mp3", "wav", "aac", "flac", "ogg", "opus", "m4a"]);
const NATIVE_PCM = new Set(["pcm_s16le", "pcm_s24le", "pcm_s32le", "pcm_f32le", "pcm_u8"]);

/** Can the window play this file as it is? `ext` is the file's extension without the dot, lowercase. */
export function canPlayNatively(ext: string, info: ProbeInfo): boolean {
  if (info.video) {
    if (!NATIVE_VIDEO_CONTAINERS.has(ext) || !NATIVE_VIDEO_CODECS.has(info.video.codec)) {
      return false;
    }
    if (
      info.video.codec === "h264" &&
      !(info.video.pixelFormat && NATIVE_H264_PIXEL_FORMATS.has(info.video.pixelFormat))
    ) {
      return false;
    }
    return info.audio === null || NATIVE_AUDIO_CODECS.has(info.audio.codec);
  }
  // Audio only.
  if (!info.audio) return false;
  if (NATIVE_AUDIO_FILE_CONTAINERS.has(ext)) {
    return (
      NATIVE_AUDIO_CODECS.has(info.audio.codec) ||
      (ext === "wav" && NATIVE_PCM.has(info.audio.codec))
    );
  }
  return NATIVE_VIDEO_CONTAINERS.has(ext) && NATIVE_AUDIO_CODECS.has(info.audio.codec);
}

export type HdrTransfer = "smpte2084" | "arib-std-b67";

/** PQ (HDR10, Dolby Vision's base layer) or HLG: needs tone mapping before an SDR window shows it right. */
export function hdrTransferOf(info: ProbeInfo): HdrTransfer | null {
  const transfer = info.video?.colorTransfer;
  return transfer === "smpte2084" || transfer === "arib-std-b67" ? transfer : null;
}
