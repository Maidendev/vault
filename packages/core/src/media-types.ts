import { splitExt } from "./paths";
import type { EntryKind } from "./schemas/entry";

// What the app's own window can show without help. The desktop main process
// serves only these files to the page (vault-media://), and the preview panel
// uses the same lists to decide between "play it", "show it" and "say why not".

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  // Video. .mov and .m4v are served as MP4: Chromium reads them with the same
  // demuxer and is stricter about the QuickTime type.
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  // Audio
  mp3: "audio/mpeg",
  wav: "audio/wav",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  m4a: "audio/mp4",
  // Images Chromium decodes
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
};

const BROWSER_IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp"]);
const NATIVE_VIDEO_EXT = new Set(["mp4", "m4v", "mov", "webm", "mkv"]);

function extensionOf(name: string): string {
  return splitExt(name).ext.slice(1).toLowerCase();
}

/** The content type to serve a file as, or null when the window can't show it as it is. */
export function mimeForName(name: string): string | null {
  return MIME_BY_EXT[extensionOf(name)] ?? null;
}

/** Can an <img> show this file itself? (TIFF, EXR, DPX and camera RAW can't.) */
export function canBrowserShowImage(name: string): boolean {
  return BROWSER_IMAGE_EXT.has(extensionOf(name));
}

/**
 * Worth trying in a <video> or <audio> element. A "yes" is only a container
 * check: the codec inside (ProRes, DNxHR, HEVC) can still fail, and the player
 * has to handle that.
 */
export function mayPlayNatively(name: string, kind: EntryKind): boolean {
  const ext = extensionOf(name);
  if (kind === "video") return NATIVE_VIDEO_EXT.has(ext);
  if (kind === "audio") return mimeForName(name)?.startsWith("audio/") ?? false;
  return false;
}

/**
 * Width and height from the first bytes of a PNG or JPEG, without decoding it;
 * null if they can't be found. Lets the app refuse to decode a small file that
 * would expand to gigabytes of pixels.
 */
export function imageSizeFromHeader(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
  const u32 = (i: number) => u16(i) * 65536 + u16(i + 2);
  // PNG: 8-byte signature, then the IHDR chunk holds width and height.
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { width: u32(16), height: u32(20) };
  }
  // JPEG: walk the marker segments until a "start of frame".
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1] ?? 0;
      if (marker === 0xff) {
        i += 1; // fill byte
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2; // standalone marker, no length
        continue;
      }
      const isFrame =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return i + 9 <= b.length ? { width: u16(i + 7), height: u16(i + 5) } : null;
      i += 2 + u16(i + 2);
    }
  }
  return null;
}

/** Kinds that get a picture on their card. */
export function hasPoster(kind: EntryKind): boolean {
  return kind === "video" || kind === "image";
}

/** Kinds the media protocol will serve at all. Everything else stays unreadable to the page. */
export function isServableKind(kind: EntryKind): boolean {
  return kind === "video" || kind === "audio" || kind === "image";
}
