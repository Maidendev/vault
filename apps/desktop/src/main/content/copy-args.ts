import type { HdrTransfer } from "../media/probe";
import { toRec709 } from "../media/proxy-args";

// The ffmpeg arguments for the small copy of a clip that is uploaded for content search:
// H.264 + AAC in an MP4, 360 pixels on its short side (the smallest Twelve Labs takes),
// about half a megabit a second, so an hour of footage is about 225 MB however big the
// original is. Pure: this builds the list; ffmpeg.ts runs it. Argument arrays only.
//
// The original is only read. The copy is written to the app's own folder and removed as
// soon as it has been uploaded.

export interface ContentCopyOptions {
  input: string;
  output: string;
  hasAudio: boolean;
  /** Set when the picture is HDR and this ffmpeg can tone map it. */
  hdr: HdrTransfer | null;
}

/** Short side exactly 360 (a smaller picture is enlarged: under 360 is refused), the other side even. */
const FIT = "scale=w='if(gt(iw,ih),-2,360)':h='if(gt(iw,ih),360,-2)'";

export function contentCopyArgs(o: ContentCopyOptions): string[] {
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-nostats",
    "-progress",
    "pipe:1",
    // Only the file itself and our pipes: a playlist inside a "video" must not make
    // ffmpeg fetch a URL or read other files.
    "-protocol_whitelist",
    "file,pipe",
    "-i",
    `file:${o.input}`,
    "-map",
    "0:v:0",
    "-vf",
    toRec709(FIT, o.hdr),
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    // A fixed rate, so the size (and what it costs to keep) can be told beforehand.
    "-b:v",
    "400k",
    "-maxrate",
    "440k",
    "-bufsize",
    "880k",
    "-g",
    "60",
    "-pix_fmt",
    "yuv420p",
  ];
  if (o.hasAudio) args.push("-map", "0:a:0", "-c:a", "aac", "-b:a", "64k", "-ac", "2");
  else args.push("-an");
  args.push(
    "-sn",
    "-dn",
    "-map_metadata",
    "-1", // titles, GPS and camera notes in the original stay on this computer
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
