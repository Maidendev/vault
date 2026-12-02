import { z } from "zod";
import { rateSchema } from "./time";

// What ffprobe-style probing reports, stored once per fingerprint. Seconds from
// ffmpeg are converted to frames once, in the probe adapter (desktop main,
// media/details.ts). The Details panel lays this out the way MaidenPlayer's
// File Information does.

export const HDR_KINDS = ["none", "HDR10", "HDR10+", "HLG", "DolbyVision"] as const;

/** How a video stream is built: every frame stands alone, or frames depend on others. */
export const gopSchema = z.object({
  structure: z.enum(["intra", "long-gop"]),
  /** Frames between keyframes, when two keyframes were seen in what was read. */
  keyframeInterval: z.number().int().positive().nullable(),
  /** Does it use B-frames? null when it couldn't be told. */
  bFrames: z.boolean().nullable(),
});
export type Gop = z.infer<typeof gopSchema>;

export const mediaInfoSchema = z.object({
  /** ffmpeg's name for the container: "mov,mp4,m4a,3gp,3g2,mj2", "matroska,webm", "mxf", "dpx_pipe". */
  container: z.string(),
  durationFrames: z.number().int().nullable(),
  /** The same length in seconds, for display where frames would mislead (audio only, odd rates). */
  durationSeconds: z.number().min(0).nullable(),
  rate: rateSchema.nullable(),
  /** "01:00:00:00". */
  startTimecode: z.string().nullable(),
  reel: z.string().nullable(),
  /** Whole-file bit rate in kb/s. */
  bitrateKbps: z.number().nonnegative().nullable(),
  /** As written in the file ("2025-03-13T22:42:47.000000Z"). */
  createdAt: z.string().nullable(),
  /** The program that wrote the file ("Blackmagic Design DaVinci Resolve Studio"). */
  encoder: z.string().nullable(),
  video: z
    .object({
      codec: z.string(),
      profile: z.string().nullable(),
      /** The codec's four-character tag ("avc1", "apch"). */
      tag: z.string().nullable(),
      /** "4", "4.1", "5.1": H.264 and HEVC only. */
      level: z.string().nullable(),
      width: z.number().int().nullable(),
      height: z.number().int().nullable(),
      /** Pixel aspect ("1:1") and display aspect ("12:5"). */
      sar: z.string().nullable(),
      dar: z.string().nullable(),
      pixelFormat: z.string().nullable(),
      bitDepth: z.number().int().nullable(),
      /** "4:2:0", "4:2:2", "4:4:4", "4:1:1", "4:1:0", or "RGB". */
      chroma: z.string().nullable(),
      alpha: z.boolean(),
      scan: z.enum(["progressive", "tff", "bff"]).nullable(),
      colour: z.object({
        primaries: z.string().nullable(),
        transfer: z.string().nullable(),
        matrix: z.string().nullable(),
        /** "tv" (limited) or "pc" (full). */
        range: z.string().nullable(),
      }),
      hdr: z.enum(HDR_KINDS).nullable(),
      bitrateKbps: z.number().nonnegative().nullable(),
      gop: gopSchema.nullable(),
    })
    .nullable(),
  audio: z.array(
    z.object({
      codec: z.string(),
      profile: z.string().nullable(),
      channels: z.number().int().nullable(),
      /** "stereo", "5.1", "7.1". */
      layout: z.string().nullable(),
      sampleRate: z.number().int().nullable(),
      /** Whole bits for PCM; null for codecs that don't have one (AAC, MP3). */
      bitDepth: z.number().int().nullable(),
      bitrateKbps: z.number().nonnegative().nullable(),
      language: z.string().nullable(),
    }),
  ),
  captions: z.array(z.object({ format: z.string(), language: z.string().nullable() })),
  camera: z
    .object({
      make: z.string().nullable(),
      model: z.string().nullable(),
      clip: z.string().nullable(),
    })
    .nullable(),
  probedAt: z.string(),
});
export type MediaInfo = z.infer<typeof mediaInfoSchema>;
