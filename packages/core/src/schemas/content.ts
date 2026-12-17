import { z } from "zod";
import { entryRefSchema } from "./entry";

// Content search: finding clips by what is in them, through Twelve Labs
// (docs/plan/INTEGRATIONS.md section 4). Twelve Labs is a cloud service, so a small copy of
// each clip is uploaded to it. Nothing is sent until the person has switched Indexing on for
// a folder, read the estimate for it, and pressed Send.
//
// This file holds the shapes that cross a boundary: Twelve Labs' answers, the audit log's
// lines, and what the page is told. The calls themselves are made by the desktop main
// process only.

// --- limits and prices -------------------------------------------------------------------

/** The small copy that is uploaded: H.264 + AAC, 360 pixels on its short side, about this many bits a second. */
export const CONTENT_COPY_BITS_PER_SECOND = 500_000;
/** Twelve Labs takes one file of up to 200 MB in a single upload. */
export const CONTENT_MAX_UPLOAD_BYTES = 200 * 1000 * 1000;
/** Twelve Labs refuses clips shorter than this, */
export const CONTENT_MIN_SECONDS = 4;
/** longer than this, */
export const CONTENT_MAX_SECONDS = 4 * 60 * 60;
/** or wider (or taller) than this. */
export const CONTENT_MAX_ASPECT = 2.4;
/** Twelve Labs' list price for keeping what was uploaded, read 16 Dec 2026. An estimate, not a bill. */
export const CONTENT_STORAGE_USD_PER_GB_MONTH = 0.065;
export const CONTENT_MODEL = "marengo3.0";

/** About how big the uploaded copy of a clip this long will be. */
export function estimateCopyBytes(seconds: number): number {
  return Math.ceil((Math.max(0, seconds) * CONTENT_COPY_BITS_PER_SECOND) / 8);
}

/** About what Twelve Labs charges each month to keep this much. */
export function storageUsdPerMonth(bytes: number): number {
  return (Math.max(0, bytes) / 1e9) * CONTENT_STORAGE_USD_PER_GB_MONTH;
}

/** What Vault read from a clip before deciding whether it can be sent. */
export interface ClipFacts {
  seconds: number | null;
  width: number | null;
  height: number | null;
  hasVideo: boolean;
}

/** Why a clip can't be sent, in plain words; null when it can. Checked here so nothing is uploaded only to be refused. */
export function clipProblem(facts: ClipFacts): string | null {
  if (!facts.hasVideo) return "No picture in the file";
  if (facts.seconds === null || facts.width === null || facts.height === null) {
    return "Couldn't be read";
  }
  if (facts.seconds < CONTENT_MIN_SECONDS) return `Shorter than ${CONTENT_MIN_SECONDS} seconds`;
  if (facts.seconds > CONTENT_MAX_SECONDS) return "Longer than 4 hours";
  const aspect = Math.max(facts.width / facts.height, facts.height / facts.width);
  if (aspect > CONTENT_MAX_ASPECT) return "Wider or taller than 2.4 to 1";
  if (estimateCopyBytes(facts.seconds) > CONTENT_MAX_UPLOAD_BYTES * 0.92) {
    return "Longer than about 49 minutes (not supported yet)";
  }
  return null;
}

// --- Twelve Labs' answers ----------------------------------------------------------------
// Only the fields Vault uses; anything else in an answer is ignored.

export const tlErrorSchema = z.object({
  code: z.string().min(1).max(200),
  message: z.string().max(2000).optional(),
});

export const tlCreatedSchema = z.object({ _id: z.string().min(1).max(200) });

export const TL_ASSET_STATES = ["processing", "ready", "failed"] as const;
export const tlAssetSchema = z.object({
  _id: z.string().min(1).max(200),
  status: z.enum(TL_ASSET_STATES),
  error: z.unknown().optional(),
});

export const TL_INDEXED_STATES = [
  "pending",
  "queued",
  "validating",
  "indexing",
  "ready",
  "failed",
] as const;
export const tlIndexedAssetSchema = z.object({
  _id: z.string().min(1).max(200),
  status: z.enum(TL_INDEXED_STATES),
  error: z.unknown().optional(),
});

/** A refusal Twelve Labs gave, in words a person can act on. */
export function tlReasonText(code: string): string {
  const known: Record<string, string> = {
    video_resolution_too_low: "The picture is too small for Twelve Labs",
    video_resolution_too_high: "The picture is too large for Twelve Labs",
    video_resolution_invalid_aspect_ratio: "Wider or taller than 2.4 to 1",
    video_duration_too_short: `Shorter than ${CONTENT_MIN_SECONDS} seconds`,
    video_duration_too_long: "Longer than 4 hours",
    video_file_broken: "Twelve Labs couldn't read the copy",
    video_filesize_too_large: "The copy was too large",
    media_filesize_too_large: "The copy was too large",
    asset_storage_limit_exceeded: "Maiden's Twelve Labs storage is full",
    workload_allowance_exhausted: "Maiden's Twelve Labs allowance is used up",
    usage_limit_exceeded: "Maiden's Twelve Labs allowance is used up",
    too_many_requests: "Twelve Labs is busy",
  };
  return known[code] ?? `Twelve Labs refused it (${code.slice(0, 80)})`;
}

/** The reason out of an `error` field, whatever shape it came in. */
export function tlErrorCode(error: unknown): string | null {
  if (typeof error === "string" && error !== "") return error.slice(0, 200);
  const parsed = tlErrorSchema.safeParse(error);
  return parsed.success ? parsed.data.code : null;
}

// --- the audit log -----------------------------------------------------------------------

/**
 * One line of `ai-audit.jsonl`: that a call was made, never what was in it. No search text,
 * no key, no signed address, no file name.
 */
export const aiAuditLineSchema = z
  .object({
    at: z.string(),
    vendor: z.literal("twelvelabs"),
    model: z.string().max(100),
    purpose: z.enum([
      "create-index",
      "upload",
      "check-upload",
      "index",
      "check-index",
      "remove",
      "search",
    ]),
    usage: z.object({
      bytes: z.number().int().min(0),
      seconds: z.number().min(0),
      searches: z.number().int().min(0),
    }),
    durationMs: z.number().int().min(0),
    /** SHA-256 of the request's method, path and body. */
    requestHash: z.string().regex(/^[0-9a-f]{64}$/),
    /** The HTTP status; 0 when Twelve Labs couldn't be reached. */
    status: z.number().int().min(0).max(999),
    ok: z.boolean(),
  })
  .strict();
export type AiAuditLine = z.infer<typeof aiAuditLineSchema>;

// --- what Vault remembers (`content.db` in the app's data folder) ------------------------
// Unlike the catalog this is not a cache: it is the only record of which clip was sent and
// what Twelve Labs calls it, so it is never thrown away to "start again".

/**
 * queued: waiting to be sent. copying / uploading: being sent now. checking: Twelve Labs is
 * looking at the upload. indexing: it is being made searchable. ready: searchable.
 * failed: not sent, with the reason. removing: its file is gone, the stored copy is to be removed.
 */
export const CONTENT_CLIP_STATES = [
  "queued",
  "copying",
  "uploading",
  "checking",
  "indexing",
  "ready",
  "failed",
  "removing",
] as const;
export type ContentClipState = (typeof CONTENT_CLIP_STATES)[number];

/** One measured file: where it is, what is in it, and the key that follows its content around. */
export const contentFileRowSchema = z.object({
  volumeId: z.string().min(1).max(400),
  path: z.string().min(1).max(8192),
  /** Size and modified time, as in the catalog. */
  fingerprint: z.string().min(1).max(100),
  /** Made from the file's size and its first and last 64 KB: the same for a copy, a rename or a move. */
  key: z.string().min(1).max(100),
  name: z.string().min(1).max(1024),
  seconds: z.number().min(0).nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  hasAudio: z.boolean(),
  hdr: z.enum(["smpte2084", "arib-std-b67"]).nullable(),
  /** Why it can't be sent; null when it can. */
  problem: z.string().max(200).nullable(),
});
export type ContentFileRow = z.infer<typeof contentFileRowSchema>;

/** One clip Vault has sent, is sending or will send. */
export const contentClipRowSchema = z.object({
  key: z.string().min(1).max(100),
  state: z.enum(CONTENT_CLIP_STATES),
  name: z.string().min(1).max(1024),
  seconds: z.number().min(0),
  assetId: z.string().min(1).max(200).nullable(),
  indexedAssetId: z.string().min(1).max(200).nullable(),
  bytesSent: z.number().int().min(0),
  error: z.string().max(300).nullable(),
  attempts: z.number().int().min(0),
  /** ISO 8601. */
  updatedAt: z.string(),
});
export type ContentClipRow = z.infer<typeof contentClipRowSchema>;

// --- what the page is told ---------------------------------------------------------------

export const CONTENT_STEPS = ["copying", "uploading", "checking", "indexing"] as const;

export const contentStatusSchema = z.object({
  /** False in a copy of Vault built without the key: content search is off and says nothing. */
  available: z.boolean(),
  /** The person paused sending. */
  paused: z.boolean(),
  /** Clips waiting to be sent. */
  waiting: z.number().int().min(0),
  /** Clips sent that Twelve Labs is still working on. */
  working: z.number().int().min(0),
  /** Clips that can be searched. */
  ready: z.number().int().min(0),
  failed: z.number().int().min(0),
  /** Bytes uploaded for the clips Twelve Labs is keeping. */
  storedBytes: z.number().int().min(0),
  /** The clip being copied or uploaded right now. */
  current: z
    .object({
      name: z.string().max(1024),
      step: z.enum(CONTENT_STEPS),
      /** 0 to 1 while the copy is made; null otherwise. */
      progress: z.number().min(0).max(1).nullable(),
    })
    .nullable(),
  /** Something the person should know (no internet, the allowance is used up). */
  note: z.string().max(300).nullable(),
});
export type ContentStatus = z.infer<typeof contentStatusSchema>;

/** What sending a folder's clips would mean. Read before anything leaves the computer. */
export const contentEstimateSchema = z.object({
  folder: entryRefSchema,
  /** True while Vault is still reading clip lengths; the numbers below then cover `measured` of `found`. */
  measuring: z.boolean(),
  /** Video files in the folder. */
  found: z.number().int().min(0),
  measured: z.number().int().min(0),
  /** Clips that would be sent (the same clip in two places counts once). */
  clips: z.number().int().min(0),
  seconds: z.number().min(0),
  /** About how much would be uploaded. */
  uploadBytes: z.number().int().min(0),
  /** About what keeping it costs each month, in US dollars. */
  monthlyUsd: z.number().min(0),
  /** Clips already sent, or on their way. */
  sent: z.number().int().min(0),
  /** Clips that will be left out, by reason. */
  left: z.array(z.object({ reason: z.string().max(200), count: z.number().int().min(1) })).max(50),
});
export type ContentEstimate = z.infer<typeof contentEstimateSchema>;

export const CONTENT_CONTROLS = ["pause", "resume", "retry"] as const;
export type ContentControl = (typeof CONTENT_CONTROLS)[number];
