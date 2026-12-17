import type { ClipFacts } from "@maiden-vault/core";
import { execFile, spawn } from "node:child_process";
import os from "node:os";
import { ffmpegBinary } from "../media/ffmpeg";
import { hdrTransferOf, parseFfmpegInfo, type HdrTransfer } from "../media/probe";
import { contentCopyArgs } from "./copy-args";

// Running the bundled ffmpeg for content search: reading what is in a clip, and making the
// small copy that is uploaded. The original is only ever read. Argument arrays, never a
// shell string.

const PROBE_TIMEOUT_MS = 20_000;

export interface ClipInspection extends ClipFacts {
  hasAudio: boolean;
  /** Set when the picture is HDR and this ffmpeg can tone map it. */
  hdr: HdrTransfer | null;
}

function ffmpegText(binary: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      {
        encoding: "utf8",
        timeout: PROBE_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      },
      // ffmpeg exits non-zero when told to read without writing: the description is on stderr either way.
      (_error, stdout, stderr) => resolve(`${String(stderr)}\n${String(stdout)}`),
    );
  });
}

let zscale: Promise<boolean> | null = null;

/** What is in the file; null if ffmpeg isn't there or can't read it. */
export async function inspectClip(absPath: string): Promise<ClipInspection | null> {
  const binary = ffmpegBinary();
  if (!binary) return null;
  const info = parseFfmpegInfo(
    await ffmpegText(binary, [
      "-hide_banner",
      "-nostdin",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      `file:${absPath}`,
    ]),
  );
  if (!info) return null;
  const transfer = hdrTransferOf(info);
  zscale ??= ffmpegText(binary, ["-hide_banner", "-filters"]).then((t) => /\bzscale\b/.test(t));
  return {
    seconds: info.durationSeconds,
    width: info.video?.width ?? null,
    height: info.video?.height ?? null,
    hasVideo: info.video !== null,
    hasAudio: info.audio !== null,
    hdr: transfer && (await zscale) ? transfer : null,
  };
}

export interface ContentCopyJob {
  input: string;
  output: string;
  hasAudio: boolean;
  hdr: HdrTransfer | null;
  seconds: number;
  /** 0 to 1. */
  onProgress(done: number): void;
  signal: AbortSignal;
}

/** Makes the small copy at `output`. Rejects if ffmpeg fails or the job is cancelled. */
export function makeContentCopy(job: ContentCopyJob): Promise<void> {
  return new Promise((resolve, reject) => {
    const binary = ffmpegBinary();
    if (!binary) {
      reject(new Error("The video tools aren't installed with this copy of Maiden Vault"));
      return;
    }
    const child = spawn(binary, contentCopyArgs(job), {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      signal: job.signal,
    });
    try {
      // Below normal: the app and everything else stay responsive while it works.
      if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Not allowed on this system; it runs at normal priority.
    }
    let tail = "";
    child.stdout.on("data", (chunk: Buffer) => {
      tail = (tail + chunk.toString("utf8")).slice(-2000);
      const all = [...tail.matchAll(/out_time_us=(\d+)/g)];
      const last = all[all.length - 1]?.[1];
      if (last && job.seconds > 0) {
        job.onProgress(Math.min(0.99, Number(last) / 1_000_000 / job.seconds));
      }
    });
    child.stderr.resume();
    child.on("error", () => reject(new Error("The copy couldn't be made")));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error("This clip couldn't be converted"));
    });
  });
}
