import {
  DEFAULT_SEQUENCE_RATE,
  PROXY_ID,
  type PlayOptions,
  type PlaybackPlan,
  type Rate,
} from "@maiden-vault/core";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ffmpegBinary } from "./ffmpeg";
import { canPlayNatively, hdrTransferOf, parseFfmpegInfo, type ProbeInfo } from "./probe";
import { PROXY_LONGEST_SIDE, proxyArgs, type ProxyArgsOptions } from "./proxy-args";
import type { FoundSequence } from "./sequence";

// Deciding how a file plays, and making a proxy when the window can't play it.
//
//   Can the window play it as it is?  Yes → say "native"; the file is served as it is.
//   No (ProRes, DNxHR, MXF, HEVC, 10-bit H.264, AVI, an image sequence …)
//     → one ffmpeg job makes an H.264/AAC MP4 in the app's cache folder. The page
//       asks again every half second and gets the progress, then the address.
//
// The page can't start or stop anything on its own: asking for a plan starts the
// job, and a job nobody has asked about for a while is stopped and its partial
// file removed, so clicking through a folder of ProRes files doesn't leave a pile
// of conversions running. The user's files are only ever read.

/** Bump when the arguments change so old proxies are made again. */
const PROXY_VERSION = "1";
/** Conversions that run at once: enough to keep a fast machine busy, few enough to leave it usable. */
const MAX_RUNNING = 2;
/** A job nobody has asked about for this long is stopped. The page asks every ~500 ms. */
const IDLE_MS = 20_000;
const SWEEP_MS = 5_000;
/** After a failure, don't try the same thing again for this long. */
const RETRY_AFTER_MS = 30_000;
const PROBE_TIMEOUT_MS = 20_000;
const KEEP_MS = 14 * 24 * 60 * 60 * 1000;
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_BYTES = 8 * 1024 * 1024 * 1024;
const PARTIAL_MAX_AGE_MS = 60 * 60 * 1000;

export interface PlayRequest {
  /** Absolute path of the file (for a sequence: any frame of it), already checked by the caller. */
  absPath: string;
  /** Changes whenever the file does, e.g. "bytes:mtimeMs". */
  fingerprint: string;
  mode: PlayOptions["mode"];
  frameRate: Rate | null;
  /** Required for mode "sequence". */
  sequence: FoundSequence | null;
}

type ProxyPlan = Extract<PlaybackPlan, { kind: "proxy" }>;
export type PlayResult = { kind: "native" } | ProxyPlan;

export interface PlaybackService {
  plan(request: PlayRequest): Promise<PlayResult>;
  /** Where a proxy's file is, for the media protocol. Null for anything that isn't a proxy id. */
  proxyPath(id: string): string | null;
  /** Deletes old proxies, leftovers of interrupted conversions, and the oldest when the cache is too big. */
  prune(): Promise<void>;
  /** Stops every running conversion (the app is closing). */
  stop(): void;
}

interface Job {
  id: string;
  output: string;
  options: Omit<ProxyArgsOptions, "output">;
  durationSeconds: number | null;
  state: "queued" | "running";
  progress: number | null;
  lastAsked: number;
  child: ChildProcess | null;
  cancelled: boolean;
}

const waiting = (progress: number | null): ProxyPlan => ({
  kind: "proxy",
  url: null,
  ready: false,
  progress,
  error: null,
});
const failedPlan = (message: string): ProxyPlan => ({
  kind: "proxy",
  url: null,
  ready: false,
  progress: null,
  error: message,
});

function extensionOf(name: string): string {
  return path.extname(name).slice(1).toLowerCase();
}

async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(
    (s) => s.isFile(),
    () => false,
  );
}

export function createPlaybackService(
  cacheDir: string,
  buildUrl: (id: string) => string,
): PlaybackService {
  const jobs = new Map<string, Job>();
  const failures = new Map<string, { message: string; until: number }>();
  const probes = new Map<string, ProbeInfo | null>();
  let running = 0;
  let sweeper: NodeJS.Timeout | null = null;
  let zscale: Promise<boolean> | null = null;

  const fileFor = (id: string) => path.join(cacheDir, id.slice(0, 2), id);

  // --- looking inside a file -------------------------------------------------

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

  async function probe(binary: string, absPath: string, fingerprint: string) {
    const key = `${absPath}\0${fingerprint}`;
    if (probes.has(key)) return probes.get(key) ?? null;
    const text = await ffmpegText(binary, [
      "-hide_banner",
      "-nostdin",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      `file:${absPath}`,
    ]);
    const info = parseFfmpegInfo(text);
    if (probes.size >= 256) probes.delete(probes.keys().next().value as string);
    probes.set(key, info);
    return info;
  }

  /** Does this ffmpeg have the colour tools HDR tone mapping needs? (Asked once.) */
  function hasZscale(binary: string): Promise<boolean> {
    zscale ??= ffmpegText(binary, ["-hide_banner", "-filters"]).then((t) => /\bzscale\b/.test(t));
    return zscale;
  }

  // --- running a conversion --------------------------------------------------

  function ensureSweeper() {
    if (sweeper) return;
    sweeper = setInterval(() => {
      const now = Date.now();
      for (const job of [...jobs.values()]) {
        if (now - job.lastAsked > IDLE_MS) cancel(job);
      }
      if (jobs.size === 0 && sweeper) {
        clearInterval(sweeper);
        sweeper = null;
      }
    }, SWEEP_MS);
    sweeper.unref();
  }

  function cancel(job: Job) {
    job.cancelled = true;
    if (job.state === "running") {
      job.child?.kill();
      // The close handler removes the partial file and frees the slot.
    } else {
      jobs.delete(job.id);
    }
  }

  function pump() {
    for (const job of jobs.values()) {
      if (running >= MAX_RUNNING) return;
      if (job.state === "queued") void start(job);
    }
  }

  async function start(job: Job) {
    const binary = ffmpegBinary();
    job.state = "running";
    running += 1;
    const partial = `${job.output}.partial`;

    const finish = (error: string | null, detail?: string) => {
      running -= 1;
      jobs.delete(job.id);
      if (error !== null) {
        if (detail) console.error(`[playback] ${job.id} failed:`, detail);
        failures.set(job.id, { message: error, until: Date.now() + RETRY_AFTER_MS });
      }
      void fs.rm(partial, { force: true });
      pump();
    };

    if (!binary) return finish("Playback tools aren't installed with this copy of Maiden Vault.");
    try {
      await fs.mkdir(path.dirname(job.output), { recursive: true });
    } catch {
      return finish("The preview couldn't be saved on this computer.");
    }
    if (job.cancelled) return finish(null);

    const child = spawn(binary, proxyArgs({ ...job.options, output: partial }), {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    job.child = child;
    try {
      // Below normal: the app and everything else stay responsive while it works.
      if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
    } catch {
      // Not allowed on this system; it runs at normal priority.
    }

    let errorTail = "";
    child.stderr.on("data", (chunk: Buffer) => {
      errorTail = (errorTail + chunk.toString("utf8")).slice(-4000);
    });
    let progressText = "";
    child.stdout.on("data", (chunk: Buffer) => {
      progressText = (progressText + chunk.toString("utf8")).slice(-2000);
      const all = [...progressText.matchAll(/out_time_us=(\d+)/g)];
      const last = all[all.length - 1]?.[1];
      if (last && job.durationSeconds && job.durationSeconds > 0) {
        // Never 100% until the file is in place.
        job.progress = Math.min(0.99, Number(last) / 1_000_000 / job.durationSeconds);
      }
    });

    child.on("error", (e) => finish("The preview couldn't be made.", e.message));
    child.on("close", (code) => {
      if (job.cancelled) return finish(null);
      if (code !== 0) return finish("This format couldn't be converted for preview.", errorTail);
      // Written beside, then renamed, so a half-written file is never served.
      fs.rename(partial, job.output).then(
        () => finish(null),
        (e: unknown) => finish("The preview couldn't be saved.", String(e)),
      );
    });
  }

  // --- the decision ----------------------------------------------------------

  async function plan(request: PlayRequest): Promise<PlayResult> {
    const binary = ffmpegBinary();
    if (!binary) {
      return failedPlan("Playback tools aren't installed with this copy of Maiden Vault.");
    }

    let options: Omit<ProxyArgsOptions, "output">;
    let durationSeconds: number | null;
    let keyParts: string[];
    let outputExt: "mp4" | "m4a" = "mp4";

    if (request.mode === "sequence") {
      const found = request.sequence;
      if (!found) return failedPlan("This frame isn't part of an image sequence.");
      const rate = request.frameRate ?? DEFAULT_SEQUENCE_RATE;
      options = {
        input: {
          kind: "sequence",
          pattern: found.pattern,
          start: found.run.first,
          rate,
          exr: found.run.suffix.toLowerCase() === ".exr",
        },
        hasVideo: true,
        hasAudio: false,
        hdr: null,
        longestSide: PROXY_LONGEST_SIDE,
      };
      durationSeconds = (found.run.count * rate.den) / rate.num;
      keyParts = ["sequence", found.pattern, found.fingerprint, `${rate.num}/${rate.den}`];
    } else {
      const info = await probe(binary, request.absPath, request.fingerprint);
      if (!info || (!info.video && !info.audio)) {
        return failedPlan("This file couldn't be read, so it can't be previewed.");
      }
      if (request.mode === "auto" && canPlayNatively(extensionOf(request.absPath), info)) {
        return { kind: "native" };
      }
      const hdrTransfer = hdrTransferOf(info);
      options = {
        input: { kind: "file", path: request.absPath },
        hasVideo: info.video !== null,
        hasAudio: info.audio !== null,
        hdr: hdrTransfer && (await hasZscale(binary)) ? hdrTransfer : null,
        longestSide: PROXY_LONGEST_SIDE,
      };
      outputExt = info.video ? "mp4" : "m4a";
      durationSeconds = info.durationSeconds;
      keyParts = ["file", request.absPath, request.fingerprint];
    }

    const key = createHash("sha1")
      .update([PROXY_VERSION, ...keyParts].join("\0"))
      .digest("hex");
    const id = `${key}.${outputExt}`;
    const output = fileFor(id);

    if (await exists(output)) {
      // Keep what's being used from being pruned, without touching disk on every view.
      const stats = await fs.stat(output).catch(() => null);
      if (stats && Date.now() - stats.mtimeMs > TOUCH_AFTER_MS) {
        const now = new Date();
        void fs.utimes(output, now, now).catch(() => {});
      }
      return { kind: "proxy", url: buildUrl(id), ready: true, progress: 1, error: null };
    }

    const failure = failures.get(id);
    if (failure) {
      if (Date.now() < failure.until) return failedPlan(failure.message);
      failures.delete(id);
    }

    let job = jobs.get(id);
    if (!job) {
      job = {
        id,
        output,
        options,
        durationSeconds,
        state: "queued",
        progress: null,
        lastAsked: Date.now(),
        child: null,
        cancelled: false,
      };
      jobs.set(id, job);
      ensureSweeper();
      pump();
    }
    job.lastAsked = Date.now();
    return waiting(job.progress);
  }

  // --- housekeeping ----------------------------------------------------------

  function proxyPath(id: string): string | null {
    return PROXY_ID.test(id) ? fileFor(id) : null;
  }

  async function prune(): Promise<void> {
    const now = Date.now();
    const kept: { file: string; size: number; mtimeMs: number }[] = [];
    const shards = await fs.readdir(cacheDir).catch(() => [] as string[]);
    for (const shard of shards) {
      const dir = path.join(cacheDir, shard);
      const names = await fs.readdir(dir).catch(() => [] as string[]);
      for (const name of names) {
        const file = path.join(dir, name);
        const stats = await fs.stat(file).catch(() => null);
        if (!stats?.isFile()) continue;
        const leftover = name.endsWith(".partial");
        if (
          (leftover && now - stats.mtimeMs > PARTIAL_MAX_AGE_MS) ||
          (!leftover && now - stats.mtimeMs > KEEP_MS)
        ) {
          await fs.rm(file, { force: true });
        } else if (!leftover) {
          kept.push({ file, size: stats.size, mtimeMs: stats.mtimeMs });
        }
      }
    }
    // Still too big: the least recently used go first.
    let total = kept.reduce((sum, k) => sum + k.size, 0);
    for (const k of kept.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (total <= MAX_CACHE_BYTES) break;
      await fs.rm(k.file, { force: true });
      total -= k.size;
    }
  }

  function stop() {
    for (const job of [...jobs.values()]) cancel(job);
    if (sweeper) clearInterval(sweeper);
    sweeper = null;
  }

  return { plan, proxyPath, prune, stop };
}
