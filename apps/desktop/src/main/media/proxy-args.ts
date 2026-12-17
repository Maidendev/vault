import type { Rate } from "@maiden-vault/core";
import type { HdrTransfer } from "./probe";

// The ffmpeg arguments that make a proxy: a small H.264 + AAC MP4 the window can
// always play, whatever the original is (ProRes, DNxHR, MXF, HEVC, an image
// sequence). Pure: this builds the list; playback.ts runs it. Argument arrays
// only, never a shell string, so nothing in a file name can become a command.
//
// A proxy is for looking, not for delivery: at most 1280 pixels on the long side,
// colour converted to Rec.709, first audio track mixed to stereo.

export type ProxyInput =
  /** One media file. */
  | { kind: "file"; path: string }
  /**
   * Numbered frames. `pattern` is the absolute path with a printf-style number
   * ("D:\\shots\\plate.%04d.dpx"), `start` the first frame number. `exr` frames are
   * linear light and need the sRGB curve applied to look right on a screen.
   */
  | { kind: "sequence"; pattern: string; start: number; rate: Rate; exr: boolean };

export interface ProxyArgsOptions {
  input: ProxyInput;
  /** Where ffmpeg writes (it is told the format, so the name can end in .partial). */
  output: string;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Set when the picture is HDR (PQ or HLG) and should be tone mapped down to SDR. */
  hdr: HdrTransfer | null;
  longestSide: number;
}

/** Longest side of a proxy picture. */
export const PROXY_LONGEST_SIDE = 1280;

/** Fit inside `longest`, keep the shape, never enlarge, both sides even (H.264 needs it). */
function fitFilter(longest: number): string {
  const even = Math.max(2, Math.round(longest / 2) * 2);
  return (
    `scale=w='if(gt(iw,ih),trunc(min(${even},iw)/2)*2,-2)':` +
    `h='if(gt(iw,ih),-2,trunc(min(${even},ih)/2)*2)'`
  );
}

/** The picture filter chain: size, then colour to Rec.709 8-bit (tone mapped first when HDR). */
export function proxyVideoFilter(longestSide: number, hdr: HdrTransfer | null): string {
  return toRec709(fitFilter(longestSide), hdr);
}

/** A `scale=…` filter followed by the conversion to Rec.709 8-bit (tone mapped first when HDR). */
export function toRec709(fit: string, hdr: HdrTransfer | null): string {
  if (hdr) {
    // Linear light → Hable tone map → Rec.709. Needs ffmpeg's zscale (libzimg).
    return [
      fit,
      `zscale=tin=${hdr}:min=2020_ncl:pin=2020:rin=tv:t=linear:npl=100`,
      "format=gbrpf32le",
      "zscale=p=709",
      "tonemap=tonemap=hable:desat=0",
      "zscale=t=709:m=709:r=tv",
      "format=yuv420p",
    ].join(",");
  }
  // RGB sources (DPX, TIFF, EXR) would otherwise be converted with the SD matrix and
  // come out with shifted colours; tell it Rec.709, which is what the player assumes.
  return `${fit}:out_color_matrix=bt709:out_range=tv,format=yuv420p`;
}

function rateText(rate: Rate): string {
  return `${rate.num}/${rate.den}`;
}

export function proxyArgs(o: ProxyArgsOptions): string[] {
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-nostats",
    // Progress goes to stdout as key=value lines; errors stay on stderr.
    "-progress",
    "pipe:1",
    // Only the file itself and our pipes may be opened: a playlist inside a "video"
    // (HLS, concat) must not make ffmpeg fetch a URL or read other files.
    "-protocol_whitelist",
    "file,pipe",
  ];

  if (o.input.kind === "sequence") {
    args.push("-framerate", rateText(o.input.rate), "-start_number", String(o.input.start));
    if (o.input.exr) args.push("-apply_trc", "iec61966_2_1");
    // `file:` stops a name from being read as a protocol (`http:`, `concat:`).
    args.push("-i", `file:${o.input.pattern}`);
  } else {
    args.push("-i", `file:${o.input.path}`);
  }

  if (o.hasVideo) {
    args.push("-map", "0:v:0", "-vf", proxyVideoFilter(o.longestSide, o.hdr));
    args.push(
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      // A keyframe every two seconds or so, so scrubbing in the player is quick.
      "-g",
      "48",
      "-pix_fmt",
      "yuv420p",
      "-colorspace",
      "bt709",
      "-color_primaries",
      "bt709",
      "-color_trc",
      "bt709",
      "-color_range",
      "tv",
    );
  } else {
    args.push("-vn");
  }

  if (o.hasAudio) {
    args.push("-map", "0:a:0", "-c:a", "aac", "-b:a", o.hasVideo ? "160k" : "192k", "-ac", "2");
  } else {
    args.push("-an");
  }

  args.push(
    "-sn",
    "-dn",
    "-max_muxing_queue_size",
    "1024",
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    "-y",
    `file:${o.output}`,
  );
  return args;
}
