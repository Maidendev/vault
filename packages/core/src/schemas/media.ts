import { z } from "zod";
import { rateSchema } from "./time";

// What ffprobe reports, stored once per fingerprint. Seconds from ffprobe are
// converted to frames once, in the probe adapter (Phase 2).

export const HDR_KINDS = ["none", "HDR10", "HDR10+", "HLG", "DolbyVision"] as const;

export const mediaInfoSchema = z.object({
  container: z.string(),
  durationFrames: z.number().int().nullable(),
  rate: rateSchema.nullable(),
  /** "01:00:00:00". */
  startTimecode: z.string().nullable(),
  reel: z.string().nullable(),
  video: z
    .object({
      codec: z.string(),
      profile: z.string().nullable(),
      width: z.number().int(),
      height: z.number().int(),
      sar: z.string().nullable(),
      bitDepth: z.number().int().nullable(),
      chroma: z.string().nullable(),
      scan: z.enum(["progressive", "tff", "bff"]).nullable(),
      colour: z.object({
        primaries: z.string().nullable(),
        transfer: z.string().nullable(),
        matrix: z.string().nullable(),
        range: z.string().nullable(),
      }),
      hdr: z.enum(HDR_KINDS).nullable(),
    })
    .nullable(),
  audio: z.array(
    z.object({
      codec: z.string(),
      channels: z.number().int(),
      layout: z.string().nullable(),
      sampleRate: z.number().int(),
      bitDepth: z.number().int().nullable(),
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
