import { isSafeSegment, relPathSegments } from "./paths";
import { THUMB_SIZES, type ThumbSize } from "./schemas/listing";

// The addresses the page uses to load pictures and video from this computer.
// The desktop app registers the `vault-media` scheme in its main process and
// answers these URLs after checking the drive and the path
// (apps/desktop/src/main/media/protocol.ts). The UI never builds a file path,
// only these URLs.
//
//   vault-media://file/<volumeId>/<path segments…>          the file itself, with ranges
//   vault-media://thumb/<size>/<volumeId>/<path segments…>  a small picture of it
//   vault-media://proxy/<id>                                 a playable copy the app made
//                                                            (<id> is a 40-digit hash plus .mp4 or .m4a)

export const MEDIA_SCHEME = "vault-media";

export type MediaUrl =
  | { kind: "file"; volumeId: string; path: string }
  | { kind: "thumb"; size: ThumbSize; volumeId: string; path: string }
  | { kind: "proxy"; id: string };

/** What a proxy's id looks like: the only thing the proxy route will look up. */
export const PROXY_ID = /^[0-9a-f]{40}\.(mp4|m4a)$/;

export function buildMediaUrl(media: MediaUrl): string {
  if (media.kind === "proxy") return `${MEDIA_SCHEME}://proxy/${media.id}`;
  const tail = [media.volumeId, ...relPathSegments(media.path)].map(encodeURIComponent).join("/");
  return media.kind === "file"
    ? `${MEDIA_SCHEME}://file/${tail}`
    : `${MEDIA_SCHEME}://thumb/${media.size}/${tail}`;
}

/** The inverse of buildMediaUrl; null for anything that isn't one of ours or tries to climb. */
export function parseMediaUrl(raw: string): MediaUrl | null {
  const prefix = `${MEDIA_SCHEME}://`;
  if (!raw.startsWith(prefix)) return null;
  let rest = raw.slice(prefix.length);
  const end = rest.search(/[?#]/);
  if (end >= 0) rest = rest.slice(0, end);

  const parts = rest.split("/");
  const type = parts.shift()?.toLowerCase();
  if (type === "proxy") {
    let id: string;
    try {
      id = decodeURIComponent(parts.join("/"));
    } catch {
      return null;
    }
    return PROXY_ID.test(id) ? { kind: "proxy", id } : null;
  }
  let size: ThumbSize | null = null;
  if (type === "thumb") {
    const wanted = parts.shift();
    size = THUMB_SIZES.find((s) => s === wanted) ?? null;
    if (size === null) return null;
  } else if (type !== "file") {
    return null;
  }

  const decoded: string[] = [];
  try {
    for (const part of parts) decoded.push(decodeURIComponent(part));
  } catch {
    return null;
  }
  const [volumeId, ...segments] = decoded;
  if (!volumeId || segments.length === 0 || !segments.every(isSafeSegment)) return null;

  const path = segments.join("/");
  return size === null ? { kind: "file", volumeId, path } : { kind: "thumb", size, volumeId, path };
}
