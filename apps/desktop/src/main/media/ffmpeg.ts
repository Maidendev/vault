import ffmpegStatic from "ffmpeg-static";
import { execFile } from "node:child_process";

// One job for ffmpeg so far: a still picture of a video or image file, for
// cards and previews. Phase 2 adds ffprobe, hover-scrub sprites and proxies.
//
// ffmpeg is the bundled binary (ffmpeg-static), run with an argument array and
// never through a shell, so nothing in a file name can become a command.

/** The bundled ffmpeg, or null if this install doesn't have one. */
export function ffmpegBinary(): string | null {
  if (!ffmpegStatic) return null;
  // In a packaged app the binary is unpacked next to app.asar, not inside it.
  return ffmpegStatic.replace("app.asar", "app.asar.unpacked");
}

/**
 * The arguments that make ffmpeg write one JPEG of `input` to its output.
 * The picture fits inside `longestSide` pixels, keeping its shape, with both
 * sides even. `seekSeconds` skips past black leader and logos (0 = first frame).
 * `file:` stops a name from being read as a protocol (`http:`, `concat:`).
 */
export function posterArgs(input: string, longestSide: number, seekSeconds: number): string[] {
  const longest = Math.max(2, Math.round(longestSide / 2) * 2);
  const fit =
    `scale=w='if(gt(iw,ih),min(${longest},iw),-2)':` + `h='if(gt(iw,ih),-2,min(${longest},ih))'`;
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    // A file that is really a playlist (HLS, concat) must not make ffmpeg fetch a
    // URL or read other files: only the file itself and our output pipe are allowed.
    "-protocol_whitelist",
    "file,pipe",
    ...(seekSeconds > 0 ? ["-ss", String(seekSeconds)] : []),
    "-i",
    `file:${input}`,
    "-frames:v",
    "1",
    "-an",
    "-sn",
    "-vf",
    fit,
    "-q:v",
    "3",
    "-f",
    "image2pipe",
    "-c:v",
    "mjpeg",
    "pipe:1",
  ];
}

const TIMEOUT_MS = 30_000;
const MAX_PICTURE_BYTES = 32 * 1024 * 1024;
/** Seconds into a clip for its poster; short clips fall back to the first frame. */
const POSTER_SEEK_SECONDS = 3;

function run(binary: string, args: string[], signal?: AbortSignal): Promise<Buffer | null> {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      {
        encoding: "buffer",
        maxBuffer: MAX_PICTURE_BYTES,
        timeout: TIMEOUT_MS,
        windowsHide: true,
        signal,
      },
      (error, stdout) => resolve(error ? null : stdout),
    );
  });
}

/**
 * A JPEG of the file, at most `longestSide` pixels on its longest side; null if
 * ffmpeg isn't there, can't read the file, or the request was cancelled.
 */
export async function extractPoster(
  input: string,
  longestSide: number,
  isVideo: boolean,
  signal?: AbortSignal,
): Promise<Buffer | null> {
  const binary = ffmpegBinary();
  if (!binary) return null;
  // A clip shorter than the seek point yields nothing; try again from the start.
  for (const seek of isVideo ? [POSTER_SEEK_SECONDS, 0] : [0]) {
    const picture = await run(binary, posterArgs(input, longestSide, seek), signal);
    if (picture && picture.length > 0) return picture;
    if (signal?.aborted) return null;
  }
  return null;
}
