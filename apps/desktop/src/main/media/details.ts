import {
  mediaInfoSchema,
  pixelFormatFacts,
  rationalFromFps,
  secondsToFrame,
  type Gop,
  type MediaInfo,
  type Rate,
} from "@maiden-vault/core";
import { execFile } from "node:child_process";
import { ffmpegBinary } from "./ffmpeg";
import { topLevelParts } from "./probe";

// Everything inside a media file, for the Details panel (the same things
// MaidenPlayer's File Information shows). The bundled ffmpeg has no ffprobe, so
// this reads the text ffmpeg prints when it opens a file, like probe.ts does for
// playback, but keeps all of it: profile, tag, aspect ratios, frame rate, bit
// depth, colour, audio layout, timecode, reel.
//
// Two things ffmpeg's description doesn't say are read separately and cheaply:
// the H.264 / HEVC level (one frame's header, `trace_headers`) and how the frames
// depend on each other (the type of the first 120 frames, `showinfo`).
//
// Parsing is pure and tested on real ffmpeg output. The text isn't a stable
// format: a field that doesn't parse is null, never a guess.

/** Codecs where every frame stands alone, so there is nothing to read to know the structure. */
const INTRA_ONLY = new Set([
  "prores",
  "dnxhd",
  "mjpeg",
  "jpeg2000",
  "cfhd",
  "v210",
  "rawvideo",
  "ffv1",
  "dvvideo",
  "hap",
]);

const STREAM_LINE =
  /^\s*Stream #\d+:\d+(?:\[0x[0-9a-fA-F]+\])?(?:\((\w+)\))?: (Video|Audio|Subtitle|Data|Attachment): ([A-Za-z0-9_]+)(.*)$/;
const DURATION_LINE = /Duration: (?:(\d+):(\d{2}):(\d{2}(?:\.\d+)?)|N\/A)/;
const SIZE = /^(\d{2,5})x(\d{2,5})(?:\s*\[SAR (\d+:\d+) DAR (\d+:\d+)\])?/;
const KBPS = /^(\d+(?:\.\d+)?) kb\/s/;
const METADATA_LINE = /^\s+([A-Za-z0-9_ ]+?)\s*: (.*)$/;

type Meta = Record<string, string>;

interface RawStream {
  type: "Video" | "Audio" | "Subtitle" | "Data" | "Attachment";
  language: string | null;
  codec: string;
  rest: string;
  meta: Meta;
}

const nullIfEmpty = (value: string | undefined): string | null =>
  value === undefined || value.trim() === "" ? null : value.trim();

/** "(High) (avc1 / 0x31637661)" at the start of what follows the codec name → profile and tag. */
function splitLead(rest: string): { profile: string | null; tag: string | null; after: string } {
  const lead = /^(?:\s*\([^()]*\))*/.exec(rest)?.[0] ?? "";
  let profile: string | null = null;
  let tag: string | null = null;
  for (const group of lead.matchAll(/\(([^()]*)\)/g)) {
    const text = group[1] ?? "";
    const tagged = /^(\S+) \/ 0x[0-9a-fA-F]+$/.exec(text);
    if (tagged) tag = tagged[1] ?? null;
    else if (profile === null) profile = text;
  }
  // "1 reference frame" is printed after the profile at a more talkative log level.
  const after = rest.slice(lead.length).replace(/^,\s*\d+ reference frames?/, "");
  return { profile, tag, after };
}

function sampleDepth(codec: string, sampleFormat: string | null): number | null {
  const pcm = /^pcm_[sfu](\d+)/.exec(codec);
  if (pcm?.[1]) return Number.parseInt(pcm[1], 10);
  const stated = /\((\d+) bit\)/.exec(sampleFormat ?? "");
  return stated?.[1] ? Number.parseInt(stated[1], 10) : null;
}

const LAYOUT_CHANNELS: Record<string, number> = {
  mono: 1,
  stereo: 2,
  quad: 4,
  hexagonal: 6,
  octagonal: 8,
  downmix: 2,
};

/** ffmpeg's channel text ("5.1", "5.1(side)", "stereo", "6 channels") to a count and layout name. */
function parseChannels(part: string): { channels: number; layout: string | null } | null {
  const text = part.trim();
  const named = LAYOUT_CHANNELS[text];
  if (named !== undefined) return { channels: named, layout: text };
  const count = /^(\d+) channels?(?: \(.*\))?$/.exec(text);
  if (count?.[1]) return { channels: Number.parseInt(count[1], 10), layout: null };
  const dotted = /^(\d+(?:\.\d+){1,2})(?:\([a-z]+\))?$/.exec(text);
  if (dotted?.[1]) {
    const channels = dotted[1].split(".").reduce((sum, n) => sum + Number.parseInt(n, 10), 0);
    return { channels, layout: text };
  }
  return null;
}

type VideoInfo = NonNullable<MediaInfo["video"]>;
type AudioInfo = MediaInfo["audio"][number];

function parseVideoStream(stream: RawStream): { video: VideoInfo; fps: number | null } {
  const { profile, tag, after } = splitLead(stream.rest);
  const parts = topLevelParts(after.replace(/^,?\s*/, "")).filter((p) => p !== "");

  let pixelFormat: string | null = null;
  let rangeTag: string | null = null;
  let colourTag: string | null = null;
  let fieldOrder: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let sar: string | null = null;
  let dar: string | null = null;
  let bitrateKbps: number | null = null;
  let fps: number | null = null;
  let tbr: number | null = null;

  for (const part of parts) {
    const size = SIZE.exec(part);
    // Older and ProRes lines print the aspect ratios as a part of their own, not after the size.
    const aspect = /^SAR (\d+:\d+) DAR (\d+:\d+)$/.exec(part);
    const rate = /^(\d+(?:\.\d+)?) fps$/.exec(part);
    const tbrMatch = /^(\d+(?:\.\d+)?) tbr$/.exec(part);
    const kbps = KBPS.exec(part);
    if (size) {
      width = Number.parseInt(size[1] ?? "", 10);
      height = Number.parseInt(size[2] ?? "", 10);
      sar = size[3] ?? null;
      dar = size[4] ?? null;
    } else if (aspect) {
      sar = aspect[1] ?? null;
      dar = aspect[2] ?? null;
    } else if (rate?.[1]) {
      fps = Number.parseFloat(rate[1]);
    } else if (tbrMatch?.[1]) {
      tbr = Number.parseFloat(tbrMatch[1]);
    } else if (kbps?.[1]) {
      bitrateKbps = Number.parseFloat(kbps[1]);
    } else if (pixelFormat === null && /^[a-z][a-z0-9]*(?:\(|$)/.test(part)) {
      // "yuv420p(tv, bt709, progressive)": the pixel format, then range, colour and field order.
      const open = part.indexOf("(");
      pixelFormat = (open >= 0 ? part.slice(0, open) : part).trim() || null;
      if (open >= 0) {
        const inner = part.slice(open + 1, part.lastIndexOf(")")).split(",");
        for (const item of inner.map((i) => i.trim())) {
          if (item === "tv" || item === "pc") rangeTag = item;
          else if (["progressive", "tt", "bb", "tb", "bt"].includes(item)) fieldOrder = item;
          else if (/^(left|center|topleft|top|bottomleft|bottom)$/.test(item)) continue;
          else if (item !== "" && colourTag === null) colourTag = item;
        }
      }
    }
  }

  // One tag means matrix, primaries and transfer are all that; otherwise matrix/primaries/transfer.
  const tags = colourTag?.split("/") ?? [];
  const [matrix, primaries, transfer] =
    tags.length === 3 ? tags : colourTag ? [colourTag, colourTag, colourTag] : [null, null, null];
  const known = (value: string | null | undefined) =>
    !value || value === "unknown" ? null : value;

  const facts = pixelFormat ? pixelFormatFacts(pixelFormat) : null;
  const transferName = known(transfer);
  const scan =
    fieldOrder === "progressive"
      ? ("progressive" as const)
      : fieldOrder === "tt"
        ? ("tff" as const)
        : fieldOrder === "bb"
          ? ("bff" as const)
          : null;

  return {
    fps: fps ?? tbr,
    video: {
      codec: stream.codec,
      profile,
      tag,
      level: null,
      width,
      height,
      sar,
      dar,
      pixelFormat,
      bitDepth: facts?.bitDepth ?? null,
      chroma: facts?.chroma ?? null,
      alpha: facts?.alpha ?? false,
      scan,
      colour: {
        primaries: known(primaries),
        transfer: transferName,
        matrix: known(matrix),
        range: rangeTag,
      },
      hdr:
        transferName === "smpte2084" ? "HDR10" : transferName === "arib-std-b67" ? "HLG" : "none",
      bitrateKbps,
      gop: null,
    },
  };
}

function parseAudioStream(stream: RawStream): AudioInfo {
  const { profile, after } = splitLead(stream.rest);
  const parts = topLevelParts(after.replace(/^,?\s*/, "")).filter((p) => p !== "");
  let sampleRate: number | null = null;
  let channels: number | null = null;
  let layout: string | null = null;
  let sampleFormat: string | null = null;
  let bitrateKbps: number | null = null;
  for (const part of parts) {
    const hz = /^(\d+) Hz$/.exec(part);
    const kbps = KBPS.exec(part);
    const chan = parseChannels(part);
    if (hz?.[1]) sampleRate = Number.parseInt(hz[1], 10);
    else if (kbps?.[1]) bitrateKbps = Number.parseFloat(kbps[1]);
    else if (chan && channels === null) ({ channels, layout } = chan);
    else if (/^(u8|s16|s32|s64|flt|dbl)p?(?: \(\d+ bit\))?$/.test(part)) sampleFormat = part;
  }
  return {
    codec: stream.codec,
    profile,
    channels,
    layout,
    sampleRate,
    bitDepth: sampleDepth(stream.codec, sampleFormat),
    bitrateKbps,
    language: stream.language,
  };
}

/**
 * ffmpeg's description of a file (what `ffmpeg -i file` prints) as MediaInfo.
 * Null if the text isn't a description of a readable file. `probedAt` is passed in
 * so the function stays pure.
 */
export function parseMediaInfo(text: string, probedAt: string): MediaInfo | null {
  const input = /^Input #0, (\S+?), from /m.exec(text);
  if (!input?.[1]) return null;

  const containerMeta: Meta = {};
  const streams: RawStream[] = [];
  let durationText: RegExpExecArray | null = null;
  let bitrateKbps: number | null = null;
  let target: Meta | null = null;
  let inContainer = true;

  for (const line of text.split(/\r?\n/)) {
    const stream = STREAM_LINE.exec(line);
    if (stream) {
      inContainer = false;
      streams.push({
        type: stream[2] as RawStream["type"],
        language: stream[1] && stream[1] !== "und" ? stream[1] : null,
        codec: stream[3] ?? "",
        rest: stream[4] ?? "",
        meta: {},
      });
      target = null;
      continue;
    }
    if (inContainer && /^\s*Duration:/.test(line)) {
      durationText = DURATION_LINE.exec(line);
      const rate = /bitrate: (\d+(?:\.\d+)?) kb\/s/.exec(line);
      bitrateKbps = rate?.[1] ? Number.parseFloat(rate[1]) : null;
      target = null;
      continue;
    }
    if (/^\s*Metadata:\s*$/.test(line)) {
      target = inContainer ? containerMeta : (streams.at(-1)?.meta ?? null);
      continue;
    }
    const meta = METADATA_LINE.exec(line);
    if (meta && target && meta[1] !== undefined) {
      target[meta[1].trim()] = (meta[2] ?? "").trim();
      continue;
    }
    // Any other line (a chapter, "At least one output file …") ends the metadata block.
    if (line.trim() !== "" && !/^\s{4,}/.test(line)) target = null;
  }

  const durationSeconds = durationText?.[1]
    ? Number.parseInt(durationText[1], 10) * 3600 +
      Number.parseInt(durationText[2] ?? "0", 10) * 60 +
      Number.parseFloat(durationText[3] ?? "0")
    : null;

  const firstVideo = streams.find((s) => s.type === "Video" && !s.rest.includes("(attached pic)"));
  const parsedVideo = firstVideo ? parseVideoStream(firstVideo) : null;
  const rate: Rate | null =
    parsedVideo?.fps && parsedVideo.fps > 0 ? rationalFromFps(parsedVideo.fps) : null;

  const timecode =
    nullIfEmpty(firstVideo?.meta["timecode"]) ??
    streams.map((s) => nullIfEmpty(s.meta["timecode"])).find((t) => t !== null) ??
    nullIfEmpty(containerMeta["timecode"]);
  const reel =
    streams.map((s) => nullIfEmpty(s.meta["reel_name"])).find((t) => t !== null) ??
    nullIfEmpty(containerMeta["reel_name"]);

  const candidate: MediaInfo = {
    container: input[1],
    durationSeconds,
    durationFrames:
      durationSeconds !== null && rate !== null ? secondsToFrame(durationSeconds, rate) : null,
    rate,
    startTimecode: timecode ?? null,
    reel: reel ?? null,
    bitrateKbps,
    createdAt: nullIfEmpty(containerMeta["creation_time"]),
    encoder: nullIfEmpty(containerMeta["encoder"]),
    video: parsedVideo?.video ?? null,
    audio: streams.filter((s) => s.type === "Audio").map(parseAudioStream),
    captions: streams
      .filter((s) => s.type === "Subtitle")
      .map((s) => ({ format: s.codec, language: s.language })),
    camera: null,
    probedAt,
  };
  const checked = mediaInfoSchema.safeParse(candidate);
  return checked.success ? checked.data : null;
}

function levelText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * The level from ffmpeg's `trace_headers` text: H.264 `level_idc` 40 → "4", 41 → "4.1";
 * HEVC `general_level_idc` 120 → "4", 123 → "4.1". Null for any other codec or no match.
 */
export function parseLevel(traceText: string, codec: string): string | null {
  if (codec === "h264") {
    const m = /\blevel_idc\s+[01]+ = (\d+)/.exec(traceText);
    const idc = m?.[1] ? Number.parseInt(m[1], 10) : null;
    if (idc === null || idc <= 0) return null;
    return idc === 9 ? "1b" : levelText(idc / 10);
  }
  if (codec === "hevc") {
    const m = /\bgeneral_level_idc\s+[01]+ = (\d+)/.exec(traceText);
    const idc = m?.[1] ? Number.parseInt(m[1], 10) : null;
    return idc === null || idc <= 0 ? null : levelText(Math.round((idc / 30) * 10) / 10);
  }
  return null;
}

/**
 * How frames depend on each other, from the `showinfo` lines of the first frames
 * ("… iskey:1 type:I …"). Null when fewer than two frames were seen.
 */
export function parseGop(showinfoText: string): Gop | null {
  const frames: { key: boolean; type: string }[] = [];
  for (const line of showinfoText.split(/\r?\n/)) {
    const m = /\biskey:([01])\s+type:([IPB?])/.exec(line);
    if (m) frames.push({ key: m[1] === "1", type: m[2] ?? "?" });
  }
  if (frames.length < 2) return null;
  const keyIndexes = frames.flatMap((f, i) => (f.key ? [i] : []));
  const first = keyIndexes[0];
  const second = keyIndexes[1];
  const allKeys = keyIndexes.length === frames.length;
  return {
    structure: allKeys ? "intra" : "long-gop",
    keyframeInterval: first !== undefined && second !== undefined ? second - first : null,
    bFrames: frames.some((f) => f.type === "B"),
  };
}

// ----- Running ffmpeg -----

const WHITELIST = ["-protocol_whitelist", "file,pipe"];
const READ_TIMEOUT_MS = 20_000;
const GOP_FRAMES = 120;

/** Argument arrays only; `file:` stops a name from being read as a protocol. */
export const infoArgs = (absPath: string): string[] => [
  "-hide_banner",
  "-nostdin",
  ...WHITELIST,
  "-i",
  `file:${absPath}`,
];

export const levelArgs = (absPath: string): string[] => [
  "-hide_banner",
  "-nostdin",
  "-v",
  "verbose",
  ...WHITELIST,
  "-i",
  `file:${absPath}`,
  "-map",
  "0:v:0",
  "-c",
  "copy",
  "-bsf:v",
  "trace_headers",
  "-frames:v",
  "1",
  "-f",
  "null",
  "-",
];

export const gopArgs = (absPath: string): string[] => [
  "-hide_banner",
  "-nostdin",
  ...WHITELIST,
  "-i",
  `file:${absPath}`,
  "-map",
  "0:v:0",
  "-frames:v",
  String(GOP_FRAMES),
  "-an",
  "-sn",
  "-vf",
  "showinfo",
  "-f",
  "null",
  "-",
];

/** ffmpeg's log text. It prints to stderr, and for `-i` alone it always "fails", so both are kept. */
function ffmpegLog(binary: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      {
        encoding: "utf8",
        timeout: READ_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      },
      (_error, stdout, stderr) => resolve(stderr || stdout || ""),
    );
  });
}

const cache = new Map<string, MediaInfo | null>();
const CACHE_LIMIT = 256;

export interface ReadOptions {
  /** A still image: nothing about frame structure to read. */
  isImage: boolean;
  /** Changes when the file does (size and modified time), so a changed file is read again. */
  fingerprint?: string;
}

/** Everything inside a file; null if ffmpeg isn't there or the file isn't something it can read. */
export async function readMediaInfo(
  absPath: string,
  { isImage, fingerprint }: ReadOptions,
): Promise<MediaInfo | null> {
  const key = fingerprint ? `${absPath}\0${fingerprint}` : null;
  if (key && cache.has(key)) return cache.get(key) ?? null;

  const binary = ffmpegBinary();
  if (!binary) return null;
  const info = parseMediaInfo(await ffmpegLog(binary, infoArgs(absPath)), new Date().toISOString());

  if (info?.video && !isImage) {
    const { codec } = info.video;
    const [level, gop] = await Promise.all([
      codec === "h264" || codec === "hevc"
        ? ffmpegLog(binary, levelArgs(absPath)).then((t) => parseLevel(t, codec))
        : Promise.resolve(null),
      INTRA_ONLY.has(codec)
        ? Promise.resolve<Gop>({ structure: "intra", keyframeInterval: 1, bFrames: false })
        : ffmpegLog(binary, gopArgs(absPath)).then(parseGop),
    ]);
    info.video = { ...info.video, level, gop };
  }

  if (key) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
    cache.set(key, info);
  }
  return info;
}
