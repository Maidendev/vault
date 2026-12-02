import {
  THUMB_PIXELS,
  imageSizeFromHeader,
  isFrameName,
  kindForName,
  type ThumbSize,
} from "@maiden-vault/core";
import { nativeImage } from "electron";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { extractPoster } from "./ffmpeg";

// Pictures of video and image files.
//   PNG and JPEG (not huge) are shrunk in this process.
//   macOS asks QuickLook, which draws most things.
//   Everything else, video included, is one frame from the bundled ffmpeg.
// Windows has no shell route: Electron's createThumbnailFromPath only reads
// Explorer's own cache, and it failed for every video it was tried on.
//
// Read-only on the user's files. Results are cached in the app's own data
// folder, keyed by path, size and modified time, so a changed file gets a new
// picture and an unchanged one is read back from a small file.

export interface Thumbnail {
  data: Buffer;
  mime: "image/jpeg" | "image/png";
}

export interface ThumbnailRequest {
  /** Absolute path on a connected drive, already checked by the caller. */
  absPath: string;
  name: string;
  size: ThumbSize;
  /** Changes whenever the file does, e.g. "bytes:mtimeMs". */
  fingerprint: string;
  signal?: AbortSignal;
}

export interface ThumbnailService {
  get(request: ThumbnailRequest): Promise<Thumbnail | null>;
  /** Deletes cached pictures nobody has asked for in a month. */
  prune(): Promise<void>;
}

/** How many pictures are drawn at once: enough to keep a grid filling, few enough to leave playback alone. */
const MAX_PARALLEL = 4;
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;
/** PNG and JPEG bigger than this go to ffmpeg, so a huge scan can't stall the app while it's read. */
const IN_PROCESS_MAX_BYTES = 25 * 1024 * 1024;

/** Most pixels (width × height) that are decoded inside the app; about 40 megapixels. */
const IN_PROCESS_MAX_PIXELS = 40_000_000;
/** Enough of a PNG or JPEG to find its size, even behind a large EXIF block. */
const HEADER_BYTES = 512 * 1024;

async function readHead(absPath: string, bytes: number): Promise<Buffer | null> {
  const handle = await fs.open(absPath, "r").catch(() => null);
  if (!handle) return null;
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
    return buffer.subarray(0, bytesRead);
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => {});
  }
}

/** Set VAULT_DEBUG_MEDIA=1 to see what the picture maker is doing. */
export function debugMedia(...parts: unknown[]): void {
  if (process.env.VAULT_DEBUG_MEDIA === "1") console.log("[media]", ...parts);
}

/** Runs at most `max` tasks at once, in the order asked; a task whose request was cancelled never starts. */
function createLimiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  const pump = () => {
    while (running < max && waiting.length > 0) {
      running += 1;
      waiting.shift()?.();
    }
  };
  return function run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        const done = () => {
          running -= 1;
          pump();
        };
        if (signal?.aborted) {
          done();
          reject(new Error("cancelled"));
          return;
        }
        task().then(resolve, reject).finally(done);
      });
      pump();
    });
  };
}

function fitWithin(width: number, height: number, longest: number) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** PNG and JPEG, shrunk here. Null if it isn't small enough or can't be read. */
async function drawInProcess(
  absPath: string,
  ext: string,
  longest: number,
): Promise<Thumbnail | null> {
  if (ext !== ".png" && ext !== ".jpg" && ext !== ".jpeg") return null;
  const stats = await fs.stat(absPath).catch(() => null);
  if (!stats || stats.size > IN_PROCESS_MAX_BYTES) return null;
  // A small file can still expand to gigabytes of pixels. Read its header first, and
  // leave anything big or unreadable to ffmpeg, which runs outside this process.
  const header = await readHead(absPath, HEADER_BYTES);
  const dims = header && imageSizeFromHeader(header);
  if (!dims || dims.width * dims.height > IN_PROCESS_MAX_PIXELS) return null;
  const image = nativeImage.createFromPath(absPath);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const fit = fitWithin(width, height, longest);
  const small = fit.width === width ? image : image.resize({ ...fit, quality: "good" });
  // PNG may have see-through parts, which JPEG would turn black.
  return ext === ".png"
    ? { data: small.toPNG(), mime: "image/png" }
    : { data: small.toJPEG(82), mime: "image/jpeg" };
}

async function draw(
  absPath: string,
  name: string,
  longest: number,
  signal?: AbortSignal,
): Promise<Thumbnail | null> {
  const started = Date.now();
  const ext = path.extname(name).toLowerCase();

  const direct = await drawInProcess(absPath, ext, longest);
  if (direct) {
    debugMedia("in-process picture", name, `${Date.now() - started} ms`);
    return direct;
  }

  if (process.platform === "darwin") {
    try {
      const shell = await nativeImage.createThumbnailFromPath(absPath, {
        width: longest,
        height: longest,
      });
      if (!shell.isEmpty()) return { data: shell.toJPEG(82), mime: "image/jpeg" };
    } catch {
      // QuickLook has nothing for this file; ffmpeg next.
    }
  }

  // A single DPX counts as "video" for Maiden, but it is one frame: nothing to seek into.
  const picture = await extractPoster(
    absPath,
    longest,
    kindForName(name, false) === "video" && !isFrameName(name),
    signal,
  );
  debugMedia(
    "ffmpeg picture",
    name,
    `${Date.now() - started} ms`,
    picture ? `${picture.length} bytes` : "none",
  );
  return picture ? { data: picture, mime: "image/jpeg" } : null;
}

export function createThumbnailService(cacheDir: string): ThumbnailService {
  const limit = createLimiter(MAX_PARALLEL);
  const inflight = new Map<string, Promise<Thumbnail | null>>();
  /** Files nothing could draw this session, so scrolling past them again costs nothing. */
  const noPicture = new Set<string>();

  const fileFor = (key: string, ext: "jpg" | "png") =>
    path.join(cacheDir, key.slice(0, 2), `${key}.${ext}`);

  async function fromCache(key: string): Promise<Thumbnail | null> {
    for (const [ext, mime] of [
      ["jpg", "image/jpeg"],
      ["png", "image/png"],
    ] as const) {
      const file = fileFor(key, ext);
      try {
        const data = await fs.readFile(file);
        const stats = await fs.stat(file);
        // Keep what's being used from being pruned, without touching disk on every view.
        if (Date.now() - stats.mtimeMs > TOUCH_AFTER_MS) {
          const now = new Date();
          void fs.utimes(file, now, now).catch(() => {});
        }
        return { data, mime };
      } catch {
        // Not cached under this extension.
      }
    }
    return null;
  }

  async function toCache(key: string, thumb: Thumbnail): Promise<void> {
    const file = fileFor(key, thumb.mime === "image/png" ? "png" : "jpg");
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      // Write beside, then rename, so a half-written picture is never read.
      const partial = `${file}.${process.pid}.tmp`;
      await fs.writeFile(partial, thumb.data);
      await fs.rename(partial, file);
    } catch {
      // The cache is only a speed-up; a full disk costs a redraw next time.
    }
  }

  async function get(request: ThumbnailRequest): Promise<Thumbnail | null> {
    const longest = THUMB_PIXELS[request.size];
    const key = createHash("sha1")
      .update(`${request.absPath}\0${request.fingerprint}\0${longest}`)
      .digest("hex");
    if (noPicture.has(key)) return null;

    const cached = await fromCache(key);
    if (cached) return cached;

    const pending = inflight.get(key);
    if (pending) return pending;

    const work = limit(async () => {
      const thumb = await draw(request.absPath, request.name, longest, request.signal);
      if (!thumb) {
        // A cancelled request isn't "no picture": only remember real failures.
        if (!request.signal?.aborted) noPicture.add(key);
        return null;
      }
      await toCache(key, thumb);
      return thumb;
    }, request.signal).finally(() => inflight.delete(key));
    inflight.set(key, work);
    return work;
  }

  async function prune(): Promise<void> {
    const cutoff = Date.now() - KEEP_MS;
    let shards: string[];
    try {
      shards = await fs.readdir(cacheDir);
    } catch {
      return;
    }
    for (const shard of shards) {
      const dir = path.join(cacheDir, shard);
      const files = await fs.readdir(dir).catch(() => [] as string[]);
      for (const file of files) {
        const full = path.join(dir, file);
        const stats = await fs.stat(full).catch(() => null);
        if (stats?.isFile() && stats.mtimeMs < cutoff) await fs.rm(full, { force: true });
      }
    }
  }

  return { get, prune };
}
