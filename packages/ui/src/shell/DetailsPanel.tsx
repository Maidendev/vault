import {
  SourceError,
  channelsLabel,
  codecLabel,
  colourRangeLabel,
  containerLabel,
  formatBitrate,
  formatBytes,
  formatDuration,
  formatFrameRate,
  formatSampleRate,
  formatTimecode,
  gopLabel,
  isDropFrameRational,
  scanLabel,
  type Entry,
  type MediaInfo,
  type Source,
  type Volume,
} from "@maiden-vault/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { KIND_LABELS, cx, formatDate } from "../util";

interface DetailsPanelProps {
  /** Where the details of a media file are read from. */
  source: Source;
  entry: Entry | null;
  /** The volume the entry is on, for showing where it lives. */
  volume: Volume | null;
}

const GRID = "m-0 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-2.5 gap-y-[7px] px-3.5 text-xs";

/** One line of facts. A value that isn't known isn't shown: no row of dashes for what a file doesn't say. */
function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  if (children === null || children === undefined || children === false || children === "") {
    return null;
  }
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cx("m-0 min-w-0 [overflow-wrap:anywhere]", mono && "font-mono")}>
        {children}
      </dd>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-card-border pb-3 pt-2.5">
      <h3 className="m-0 px-3.5 pb-2 text-[11px] font-bold uppercase tracking-[0.1em] text-primary-text">
        {title}
      </h3>
      <dl className={GRID}>{children}</dl>
    </section>
  );
}

const TAB = "border-0 bg-transparent px-2.5 py-2 text-xs font-semibold";

const dash = (text: string | null | undefined): string | null =>
  text === null || text === undefined || text === "" ? null : text;

/** "1920 × 800". */
const sizeText = (w: number | null, h: number | null): string | null =>
  w !== null && h !== null ? `${w} × ${h}` : null;

/** "10-bit", or "32-bit float" for the float pixel formats EXR decodes to. */
function bitDepthText(bitDepth: number | null, pixelFormat: string | null): string | null {
  if (bitDepth === null) return null;
  return /f(16|32)/.test(pixelFormat ?? "") ? `${bitDepth}-bit float` : `${bitDepth}-bit`;
}

function durationText(info: MediaInfo): string | null {
  if (info.durationFrames !== null && info.rate !== null) {
    const code = formatTimecode(info.durationFrames, info.rate, {
      dropFrame: isDropFrameRational(info.rate),
    });
    return `${code} · ${info.durationFrames.toLocaleString("en-US")} frames`;
  }
  return info.durationSeconds === null ? null : formatDuration(info.durationSeconds);
}

/** A few of the languages, then how many more: a film can carry thirty subtitle tracks. */
function languagesText(languages: (string | null)[]): string | null {
  const named = [...new Set(languages.filter((l): l is string => l !== null))];
  if (named.length === 0) return null;
  const shown = named.slice(0, 8).join(", ");
  return named.length > 8 ? `${shown} and ${named.length - 8} more` : shown;
}

function MediaDetails({ info, entry }: { info: MediaInfo; entry: Entry }) {
  const ext = entry.name.includes(".") ? (entry.name.split(".").pop() ?? "").toLowerCase() : "";
  const isImage = entry.kind === "image";
  const video = info.video;
  const hdr = video?.hdr === "HDR10" ? "HDR (PQ)" : video?.hdr === "HLG" ? "HDR (HLG)" : null;

  return (
    <>
      <Section title="Media">
        <Row label="Format">{containerLabel(info.container, ext)}</Row>
        <Row label="Duration">{isImage ? null : durationText(info)}</Row>
        <Row label="Start timecode" mono>
          {info.startTimecode}
        </Row>
        <Row label="Reel" mono>
          {info.reel}
        </Row>
        <Row label="Bitrate">
          {isImage || info.bitrateKbps === null ? null : formatBitrate(info.bitrateKbps)}
        </Row>
        <Row label="Media created">
          {info.createdAt === null ? null : formatDate(info.createdAt)}
        </Row>
        <Row label="Written by">{info.encoder}</Row>
      </Section>

      {video && (
        <Section title={isImage ? "Image" : "Video"}>
          <Row label="Codec">{codecLabel("video", video.codec, video.profile, video.tag)}</Row>
          <Row label="Level">{video.level}</Row>
          <Row label="Resolution">{sizeText(video.width, video.height)}</Row>
          <Row label="Display aspect">{video.dar}</Row>
          <Row label="Pixel aspect">{video.sar}</Row>
          <Row label="Frame rate">{isImage || !info.rate ? null : formatFrameRate(info.rate)}</Row>
          <Row label="Scan type">{video.scan ? scanLabel(video.scan) : null}</Row>
          <Row label="Pixel format" mono>
            {video.pixelFormat}
          </Row>
          <Row label="Bit depth">{bitDepthText(video.bitDepth, video.pixelFormat)}</Row>
          <Row label="Chroma">{video.chroma}</Row>
          <Row label="Alpha">{video.alpha ? "Yes" : null}</Row>
          <Row label="Color primaries">{video.colour.primaries}</Row>
          <Row label="Transfer">{video.colour.transfer}</Row>
          <Row label="Matrix">{video.colour.matrix}</Row>
          <Row label="Color range">
            {video.colour.range ? colourRangeLabel(video.colour.range) : null}
          </Row>
          <Row label="HDR">{hdr}</Row>
          <Row label="Bitrate">
            {isImage || video.bitrateKbps === null ? null : formatBitrate(video.bitrateKbps)}
          </Row>
          <Row label="GOP">{video.gop ? gopLabel(video.gop) : null}</Row>
        </Section>
      )}

      {info.audio.map((audio, i) => (
        <Section key={i} title={info.audio.length > 1 ? `Audio ${i + 1}` : "Audio"}>
          <Row label="Codec">{codecLabel("audio", audio.codec, audio.profile)}</Row>
          <Row label="Channels">{channelsLabel(audio.channels, audio.layout)}</Row>
          <Row label="Sample rate">
            {audio.sampleRate === null ? null : formatSampleRate(audio.sampleRate)}
          </Row>
          <Row label="Bit depth">{audio.bitDepth === null ? null : `${audio.bitDepth}-bit`}</Row>
          <Row label="Bitrate">
            {audio.bitrateKbps === null ? null : formatBitrate(audio.bitrateKbps)}
          </Row>
          <Row label="Language">{dash(audio.language)}</Row>
        </Section>
      ))}

      {info.captions.length > 0 && (
        <Section title="Subtitles">
          <Row label="Tracks">{String(info.captions.length)}</Row>
          <Row label="Languages">{languagesText(info.captions.map((c) => c.language))}</Row>
          <Row label="Format">{[...new Set(info.captions.map((c) => c.format))].join(", ")}</Row>
        </Section>
      )}
    </>
  );
}

/**
 * Details for the selected item: what the file system knows, then, for video, audio
 * and images, everything inside the file (codec, size, frame rate, colour, audio,
 * timecode), laid out like MaidenPlayer's File Information. Notes and QC arrive in
 * later phases.
 */
export function DetailsPanel({ source, entry, volume }: DetailsPanelProps) {
  const hasMedia =
    entry !== null && (entry.kind === "video" || entry.kind === "audio" || entry.kind === "image");

  // Read once per file state: a file that changes (size or modified time) is read again.
  const probe = useQuery({
    queryKey: [
      "probe",
      source.id,
      entry?.ref.volumeId ?? null,
      entry?.ref.path ?? null,
      entry?.size ?? null,
      entry?.mtime ?? null,
    ],
    queryFn: () => {
      if (!entry) throw new SourceError("invalid", "Nothing is selected");
      return source.probe(entry.ref);
    },
    enabled: hasMedia,
    staleTime: Infinity,
  });

  // A source that can't look inside files (the website's sample data) just shows less.
  const unavailable = probe.error instanceof SourceError && probe.error.code === "notImplemented";

  return (
    <div className="flex flex-col">
      {entry && (
        <div className="px-3.5 pt-3">
          <div className="break-all font-mono text-[13px] font-semibold" data-inspector-name>
            {entry.name}
          </div>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Details"
        className="flex gap-1 border-b border-card-border px-3.5 pt-2.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected="true"
          className={cx(TAB, "text-foreground shadow-[inset_0_-2px_0_hsl(var(--ring))]")}
        >
          Info
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          disabled
          className={cx(TAB, "text-muted-foreground")}
        >
          Notes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected="false"
          disabled
          className={cx(TAB, "text-muted-foreground")}
        >
          QC
        </button>
      </div>

      {entry ? (
        <>
          <dl className={cx(GRID, "py-3")}>
            <Row label="Kind">{KIND_LABELS[entry.kind]}</Row>
            <Row label="Size">{entry.size === null ? "—" : formatBytes(entry.size)}</Row>
            <Row label="Modified">{formatDate(entry.mtime)}</Row>
            <Row label="Created">{formatDate(entry.ctime)}</Row>
            <Row label="Drive">{volume ? volume.name : "—"}</Row>
            <Row label="Path" mono>
              {entry.ref.path}
            </Row>
          </dl>

          {hasMedia && probe.isPending && !unavailable && (
            <p
              className="m-0 border-t border-card-border px-3.5 py-3 text-xs text-muted-foreground"
              role="status"
            >
              Reading file details…
            </p>
          )}
          {hasMedia && probe.isError && !unavailable && (
            <p className="m-0 border-t border-card-border px-3.5 py-3 text-xs text-muted-foreground">
              {probe.error instanceof SourceError
                ? probe.error.message
                : "This file's details couldn't be read."}
            </p>
          )}
          {hasMedia && probe.isSuccess && <MediaDetails info={probe.data} entry={entry} />}
        </>
      ) : (
        <p className="m-0 px-3.5 py-3 text-xs text-muted-foreground">
          Select a file or folder to see its details.
        </p>
      )}
    </div>
  );
}
