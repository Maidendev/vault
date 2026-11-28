import { z } from "zod";

// ── Projects & Assets ────────────────────────────────────────────────────────
// A Project is a named job folder that can point at a directory on the local
// machine (desktop mode). Assets are media files registered under a project —
// either "linked" in place from that folder / a file picker, or "imported"
// (the app wrote the bytes itself: an upload, or a finished tool output).
// Any tool page can pull an asset in, and any tool output can be added back.

export const ASSET_KINDS = ["video", "audio", "image", "sequence", "caption", "other"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

const KIND_BY_EXT: Record<string, AssetKind> = {
  mp4: "video", mov: "video", avi: "video", mkv: "video", mxf: "video",
  m4v: "video", webm: "video", flv: "video", wmv: "video", mpg: "video",
  mpeg: "video", ts: "video", mts: "video", m2ts: "video", dpx: "video",
  mp3: "audio", wav: "audio", aac: "audio", flac: "audio", ogg: "audio",
  m4a: "audio", opus: "audio", aif: "audio", aiff: "audio",
  png: "image", jpg: "image", jpeg: "image", tif: "image", tiff: "image",
  exr: "image", webp: "image", bmp: "image", gif: "image",
  srt: "caption", vtt: "caption", scc: "caption", ttml: "caption",
  dfxp: "caption", ass: "caption", stl: "caption",
};

export function assetKindForFilename(name: string): AssetKind {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return KIND_BY_EXT[ext] ?? "other";
}

/** Extensions the folder scanner registers (everything with a known kind). */
export const SCANNABLE_EXTENSIONS = new Set(Object.keys(KIND_BY_EXT));

export const PROXY_STATUSES = ["queued", "building", "ready", "failed"] as const;
export type ProxyStatus = (typeof PROXY_STATUSES)[number];

/**
 * A small, seekable H.264 copy of a clip the browser cannot play on its own
 * (ProRes, DNxHD, MXF, an image sequence…), made by the server for the
 * monitor to play in place of the file. Renders never use it: Deliver reads
 * the original. `sourceSize`/`sourceMtime` fingerprint the file it was made
 * from, so a replaced file gets a fresh proxy.
 */
export const assetProxySchema = z.object({
  status: z.enum(PROXY_STATUSES),
  /** Absolute path of the proxy file on the machine the server runs on. */
  path: z.string(),
  width: z.number(),
  height: z.number(),
  fps: z.number().nullable(),
  /** 0‒1 while building. */
  progress: z.number(),
  /** Which encoder made it (NVIDIA NVENC, Intel Quick Sync, x264…). */
  encoder: z.string().nullable(),
  error: z.string().nullable(),
  sourceSize: z.number(),
  sourceMtime: z.number(),
  builtAt: z.string().nullable(),
  /** Bytes of the finished file. */
  size: z.number().nullable(),
});
export type AssetProxy = z.infer<typeof assetProxySchema>;

export const projectAssetSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  kind: z.enum(ASSET_KINDS),
  /** Absolute path on the machine the server runs on. */
  filePath: z.string(),
  size: z.number(),
  /** linked = registered in place (file stays the user's); imported = the app wrote this file. */
  source: z.enum(["linked", "imported"]),
  /** Which tool produced this asset, when it came from a finished job. */
  sourceTool: z.string().nullable(),
  addedAt: z.string(),
  /**
   * Numbered stills read as one clip (desktop). `filePath` is then the image2
   * pattern (C:\renders\frame_%06d.png); this carries the range and rate.
   */
  sequence: z.object({
    pattern: z.string(),
    start: z.number(),
    count: z.number(),
    fps: z.number(),
    firstFrame: z.string(),
  }).nullable().optional(),
  /** The monitor's seekable stand-in for this file, when the server has made one. */
  proxy: assetProxySchema.nullable().optional(),
  /** When the file was created on disk (ISO), as the operating system records it. */
  fileCreatedAt: z.string().nullable().optional(),
  /** The file is not where the library says (moved, renamed, drive unplugged): Reconnect media finds it. */
  offline: z.boolean().optional(),
  /**
   * The folder the asset sits in inside the media pool ("Day 1/A cam"), forward
   * slashes, no leading or trailing slash. Empty or absent is the root. Set by a
   * folder import or scan from where the file was found, and by moving the asset.
   * The file on disk never moves.
   */
  folder: z.string().optional(),
});

/** A media pool folder path as stored: forward slashes, trimmed parts, no empties, at most 20 levels. */
export function normalizeAssetFolder(folder: string): string {
  return folder.replace(/\\/g, "/").split("/").map((s) => s.trim()).filter(Boolean).slice(0, 20).join("/");
}

/** The folder and every folder above it ("a/b/c" gives a, a/b, a/b/c). */
export function assetFolderChain(folder: string): string[] {
  const parts = normalizeAssetFolder(folder).split("/").filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** A new folder in the media pool (no files yet), or a folder to drop. */
export const folderPathSchema = z.object({
  path: z.string().trim().min(1).max(1024),
});

/** A folder on disk whose files (and subfolders' files) join the media pool, keeping the folder structure. */
export const importFolderSchema = z.object({
  /** Absolute path of the folder on the machine the server runs on. */
  path: z.string().trim().min(1).max(2048),
  /** The media pool folder to put it under; the root when absent. */
  into: z.string().trim().max(1024).optional(),
});

/** Move an asset to a media pool folder ("" for the root). The file does not move. */
export const moveAssetSchema = z.object({
  folder: z.string().max(1024),
});

export const relinkAssetSchema = z.object({
  /** The file's new location (absolute). */
  path: z.string().min(1).max(4096),
});

export const renameAssetSchema = z.object({
  name: z.string().max(400),
});

export type RenamedName = { ok: true; name: string } | { ok: false; error: string };

/**
 * The name a clip in the media pool takes when it is renamed. Only the name
 * shown in MaidenPost changes — the file on disk is never touched, so other
 * timelines and other tools keep finding it. The extension stays as it was
 * (playback and the stream's content type depend on it); typing it again is
 * fine. Characters no file name may hold are replaced.
 */
export function renamedAssetName(oldName: string, requested: string, kind: string): RenamedName {
  const ext = kind === "sequence" ? "" : (/\.[A-Za-z0-9]{1,8}$/.exec(oldName)?.[0] ?? "");
  let base = requested.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim();
  if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length).trim();
  base = base.replace(/^\.+/, "").trim();
  if (!base) return { ok: false, error: "Give it a name" };
  const name = base + ext;
  if (name.length > 255) return { ok: false, error: "That name is too long (255 characters at most)" };
  return { ok: true, name };
}

export const registerSequencesSchema = z.object({
  sequences: z.array(z.object({
    pattern: z.string().trim().min(1).max(2048),
    start: z.number().int().min(0),
    count: z.number().int().min(1),
    fps: z.number().positive().max(240).default(24),
    firstFrame: z.string().trim().min(1).max(2048),
    name: z.string().trim().min(1).max(255).optional(),
    totalBytes: z.number().min(0).optional(),
  })).min(1).max(50),
});

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Optional folder on the local machine where this project's files live. */
  folderPath: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  assetCount: z.number(),
  /** Every media pool folder, sorted: the ones made by hand (which may be empty) and the ones the assets sit in. Absent on older servers. */
  folders: z.array(z.string()).optional(),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120, "Name too long"),
  folderPath: z.string().trim().max(1024).optional().nullable(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  folderPath: z.string().trim().max(1024).optional().nullable(),
});

export const registerAssetPathsSchema = z.object({
  paths: z.array(z.string().trim().min(1).max(2048)).min(1).max(500),
});

export const ingestAssetSchema = z.object({
  /** Same-origin API path of a finished tool output, e.g. /api/upscale/jobs/<id>/download */
  sourcePath: z.string().regex(/^\/api\/[A-Za-z0-9\-_/.]+$/, "Must be an /api/... path"),
  /** Optional — the source route's Content-Disposition filename wins when present. */
  name: z.string().trim().min(1).max(255).optional().nullable(),
  sourceTool: z.string().trim().max(60).optional().nullable(),
});

export type Project = z.infer<typeof projectSchema>;
export type ProjectAsset = z.infer<typeof projectAssetSchema>;
export type CreateProject = z.infer<typeof createProjectSchema>;
export type UpdateProject = z.infer<typeof updateProjectSchema>;
