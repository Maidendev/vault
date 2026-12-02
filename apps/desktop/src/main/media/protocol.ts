import {
  MEDIA_SCHEME,
  baseName,
  canBrowserShowImage,
  isServableKind,
  kindForName,
  mimeForName,
  parseByteRange,
  parseMediaUrl,
} from "@maiden-vault/core";
import { protocol } from "electron";
import { createReadStream, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { Readable } from "node:stream";
import { resolveRealInVolume } from "../fs/list";
import type { VolumeService } from "../volumes";
import type { PlaybackService } from "./playback";
import type { ThumbnailService } from "./thumbnails";

// vault-media:// — how the page gets pictures and video from this computer
// without ever holding a file path. Read-only. Every request is checked: the
// address must parse (no "..", no separators inside a name), the drive must be
// connected, the path must stay inside it, the target must be a plain file
// (no links), and the file must be a kind the preview can show.
//
//   vault-media://file/<volumeId>/<path…>          the file, with byte ranges so video seeks
//   vault-media://thumb/<size>/<volumeId>/<path…>  a cached picture of it

const plain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
  });

async function serveFile(
  request: Request,
  absPath: string,
  name: string,
  stats: Stats,
): Promise<Response> {
  const mime = mimeForName(name);
  if (!mime) return plain(415, "This format can't be shown here");

  const range = parseByteRange(request.headers.get("range"), stats.size);
  if (range === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { "content-range": `bytes */${stats.size}` },
    });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? stats.size - 1;
  const length = stats.size === 0 ? 0 : end - start + 1;

  const headers: Record<string, string> = {
    "content-type": mime,
    "content-length": String(length),
    "accept-ranges": "bytes",
    "cache-control": "no-cache",
    "x-content-type-options": "nosniff",
  };
  if (range) headers["content-range"] = `bytes ${start}-${end}/${stats.size}`;
  const status = range ? 206 : 200;

  if (request.method === "HEAD" || length === 0) return new Response(null, { status, headers });

  // Already given up on while we were checking (rapid seeking): don't open the file at all.
  if (request.signal.aborted) return new Response(null, { status: 499 });
  const stream = createReadStream(absPath, { start, end });
  // The page stopped asking (seeked elsewhere, scrolled away): stop reading.
  request.signal.addEventListener("abort", () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, { status, headers });
}

export function installMediaProtocol(deps: {
  volumes: VolumeService;
  thumbnails: ThumbnailService;
  playback: PlaybackService;
}): void {
  const { volumes, thumbnails, playback } = deps;

  async function respond(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Not allowed");
    const media = parseMediaUrl(request.url);
    if (!media) return plain(400, "Bad request");

    // A playable copy this app made: found by its hash id, never by a path from the page.
    if (media.kind === "proxy") {
      const proxy = playback.proxyPath(media.id);
      const proxyStats = proxy ? await fs.lstat(proxy).catch(() => null) : null;
      if (!proxy || !proxyStats || proxyStats.isSymbolicLink() || !proxyStats.isFile()) {
        return plain(404, "Not found");
      }
      return serveFile(request, proxy, media.id, proxyStats);
    }

    const name = baseName(media.path);
    if (!isServableKind(kindForName(name, false))) return plain(403, "Not available");

    await volumes.list();
    const volume = volumes.find(media.volumeId);
    if (!volume) return plain(404, "This drive is no longer connected");

    let absPath: string;
    try {
      // Follows links: a junction in the middle of the path can't lead off the drive.
      absPath = await resolveRealInVolume(volume.mountPath, media.path);
    } catch {
      return plain(403, "Not available");
    }

    // lstat, not stat: a link could point out of the drive.
    const stats = await fs.lstat(absPath).catch(() => null);
    if (!stats || stats.isSymbolicLink() || !stats.isFile()) return plain(404, "Not found");

    if (media.kind === "file") return serveFile(request, absPath, name, stats);

    // The biggest picture is the file itself when the window can show it as it is.
    if (media.size === "preview" && canBrowserShowImage(name)) {
      return serveFile(request, absPath, name, stats);
    }
    const thumb = await thumbnails
      .get({
        absPath,
        name,
        size: media.size,
        fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}`,
        signal: request.signal,
      })
      .catch(() => null);
    if (!thumb) return plain(404, "No picture for this file");
    return new Response(new Uint8Array(thumb.data), {
      headers: {
        "content-type": thumb.mime,
        "cache-control": "private, max-age=60",
        "x-content-type-options": "nosniff",
      },
    });
  }

  protocol.handle(MEDIA_SCHEME, (request) =>
    respond(request).catch((e: unknown) => {
      console.error("[media] request failed:", e);
      return plain(500, "Something went wrong");
    }),
  );
}
