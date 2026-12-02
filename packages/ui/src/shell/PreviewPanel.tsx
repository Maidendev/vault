import {
  DEFAULT_SEQUENCE_RATE,
  FRAME_RATE_PRESETS,
  isFrameName,
  type Entry,
  type EntryKind,
  type PlayOptions,
  type PlaybackPlan,
  type Rate,
  type SequenceInfo,
  type Source,
  type ThumbSize,
} from "@maiden-vault/core";
import { useQuery } from "@tanstack/react-query";
import { Play, Square } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { EntryIcon } from "../icons";
import { cx } from "../util";

interface PreviewPanelProps {
  source: Source;
  entry: Entry | null;
}

function Message({
  kind,
  title,
  detail,
  children,
}: {
  kind: EntryKind;
  title: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground"
    >
      <EntryIcon kind={kind} size={30} />
      <span className="text-xs">{title}</span>
      {detail && <span className="max-w-[320px] text-[11px] leading-snug">{detail}</span>}
      {children}
    </div>
  );
}

/** A picture's address from the Source: `url`, or `failed` when there's none. */
function usePicture(source: Source, entry: Entry, size: ThumbSize, enabled = true) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    source
      .thumb(entry.ref, size)
      .then((next) => {
        if (live) setUrl(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [source, entry.ref, size, enabled]);
  return { url, failed, fail: () => setFailed(true) };
}

/** A picture, fitted to the panel. Double-click for its real size (then scroll). */
function ImagePreview({ source, entry }: { source: Source; entry: Entry }) {
  const { url, failed, fail } = usePicture(source, entry, "preview");
  const [loaded, setLoaded] = useState(false);
  const [actualSize, setActualSize] = useState(false);

  if (failed) return <Message kind="image" title="No preview for this file." />;
  return (
    <div
      className={cx(
        "absolute inset-0 bg-black/35",
        actualSize ? "overflow-auto" : "overflow-hidden",
      )}
    >
      {!loaded && (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground"
        >
          Loading preview…
        </div>
      )}
      {url && (
        <img
          src={url}
          alt={entry.name}
          draggable={false}
          data-preview-image
          title="Double-click to switch between fitting the panel and actual size"
          onLoad={() => setLoaded(true)}
          onError={fail}
          onDoubleClick={() => setActualSize((on) => !on)}
          className={cx(
            actualSize ? "block max-w-none" : "h-full w-full object-contain",
            !loaded && "opacity-0",
          )}
        />
      )}
    </div>
  );
}

/** Is a proxy still being made? (Not finished and not failed.) */
function isWorking(plan: PlaybackPlan | undefined): boolean {
  return plan?.kind === "proxy" && !plan.ready && plan.error === null;
}

/**
 * How to play it, from the Source. When a proxy has to be made the Source starts
 * it on the first ask and reports progress on the next ones, so this asks again
 * every half second until it's ready or has failed.
 */
function usePlan(source: Source, entry: Entry, opts: Partial<PlayOptions>) {
  const rate = opts.frameRate ?? null;
  return useQuery({
    queryKey: [
      "playable",
      source.id,
      entry.ref.volumeId,
      entry.ref.path,
      opts.mode ?? "auto",
      rate?.num ?? 0,
      rate?.den ?? 0,
    ],
    queryFn: () => source.playable(entry.ref, opts),
    // A decided plan doesn't change; one that is still being made, or failed, is asked again.
    staleTime: (query) =>
      query.state.data?.kind === "proxy" && !query.state.data.ready ? 0 : Infinity,
    refetchInterval: (query) => (isWorking(query.state.data) ? 500 : false),
    retry: false,
  });
}

function percentText(progress: number): string {
  return `${(progress * 100).toFixed(1)}%`;
}

/**
 * Video and audio, played in the panel. Files the window can decode play as they
 * are. Everything else (ProRes, DNxHR, MXF, HEVC, 10-bit H.264, AVI, an image
 * sequence …) is converted once to a small copy that does, with progress shown
 * meanwhile. The original is never touched.
 */
function MediaPreview({
  source,
  entry,
  sequenceRate,
  autoPlay = false,
}: {
  source: Source;
  entry: Entry;
  /** Play the numbered frames around this image as a clip, at this rate. */
  sequenceRate?: Rate;
  autoPlay?: boolean;
}) {
  const isVideo = entry.kind === "video" || sequenceRate !== undefined;
  const [forceProxy, setForceProxy] = useState(false);
  const [broken, setBroken] = useState(false);
  const plan = usePlan(
    source,
    entry,
    sequenceRate
      ? { mode: "sequence", frameRate: sequenceRate }
      : { mode: forceProxy ? "proxy" : "auto" },
  );
  const poster = usePicture(source, entry, "large", isVideo);

  const data = plan.data;
  const url = data?.kind === "native" ? data.url : data?.kind === "proxy" ? data.url : null;

  // The window gave up on a file the app thought it could play: ask for a proxy instead.
  // If a proxy won't play either, that's the end of the road.
  const playerFailed = () => {
    if (data?.kind === "native" && !sequenceRate && !forceProxy) setForceProxy(true);
    else setBroken(true);
  };

  let body: ReactNode;
  if (plan.isPending) {
    body = <Message kind={entry.kind} title="Getting ready…" />;
  } else if (plan.isError) {
    body = (
      <Message
        kind={entry.kind}
        title="This can't be played."
        detail={plan.error instanceof Error ? plan.error.message : undefined}
      />
    );
  } else if (url && !broken) {
    body = isVideo ? (
      <video
        key={url}
        src={url}
        poster={poster.url ?? undefined}
        controls
        autoPlay={autoPlay}
        preload="metadata"
        data-preview-video
        onError={playerFailed}
        onLoadedMetadata={(e) => {
          // A video the window can only hear (picture codec unsupported) reports no size.
          if (data?.kind === "native" && e.currentTarget.videoWidth === 0) playerFailed();
        }}
        className="absolute inset-0 h-full w-full bg-black object-contain"
      />
    ) : (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-4">
        <EntryIcon kind="audio" size={34} className="text-muted-foreground" />
        <audio
          key={url}
          src={url}
          controls
          autoPlay={autoPlay}
          preload="metadata"
          data-preview-audio
          onError={playerFailed}
          className="w-full max-w-[420px]"
        />
      </div>
    );
  } else {
    const failed = broken || data?.kind !== "proxy" || data.error !== null;
    const progress = data?.kind === "proxy" ? data.progress : null;
    body = (
      <>
        {isVideo && poster.url && !poster.failed && (
          <img
            src={poster.url}
            alt=""
            draggable={false}
            onError={poster.fail}
            className="absolute inset-0 h-full w-full object-contain opacity-35"
          />
        )}
        <div className="absolute inset-0 flex items-center justify-center">
          {failed ? (
            <Message
              kind={entry.kind}
              title="This format can't be played."
              detail={
                data?.kind === "proxy" && data.error
                  ? data.error
                  : "Maiden Vault couldn't make a preview of this file."
              }
            />
          ) : (
            <Message
              kind={entry.kind}
              title={
                progress === null
                  ? "Preparing preview…"
                  : `Preparing preview… ${percentText(progress)}`
              }
              detail="This needs a one-time conversion before it can play here. Your original file isn't changed."
            >
              <div
                role="progressbar"
                aria-label="Preparing preview"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
                className="h-1 w-48 overflow-hidden rounded-full bg-white/10"
              >
                <div
                  className={cx(
                    "h-full rounded-full bg-primary",
                    progress === null && "w-1/3 animate-pulse",
                  )}
                  style={progress === null ? undefined : { width: percentText(progress) }}
                />
              </div>
            </Message>
          )}
        </div>
      </>
    );
  }
  return <div className="absolute inset-0 bg-black/35">{body}</div>;
}

function SequenceBar({
  info,
  rate,
  onRate,
  playing,
  onToggle,
}: {
  info: SequenceInfo;
  rate: Rate;
  onRate: (rate: Rate) => void;
  playing: boolean;
  onToggle: () => void;
}) {
  const selected = FRAME_RATE_PRESETS.find(
    (p) => p.rate.num === rate.num && p.rate.den === rate.den,
  );
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-t border-card-border bg-card px-3 py-2 text-xs">
      <span
        className="min-w-0 flex-1 basis-40 truncate font-mono"
        title={info.label}
        data-sequence-label
      >
        {info.label}
      </span>
      <span
        className="text-muted-foreground"
        title={
          info.gaps > 0
            ? "Some frame numbers are missing from this set. The continuous run that includes this frame plays."
            : undefined
        }
      >
        {info.count.toLocaleString("en-US")} frames
        {info.gaps > 0 ? ` · ${info.gaps.toLocaleString("en-US")} missing` : ""}
      </span>
      <label className="flex items-center gap-1.5 text-muted-foreground">
        <span>fps</span>
        <select
          aria-label="Frame rate"
          value={selected?.label ?? "24"}
          onChange={(e) => {
            const next = FRAME_RATE_PRESETS.find((p) => p.label === e.target.value);
            if (next) onRate(next.rate);
          }}
          className="rounded-md border border-card-border bg-background px-1.5 py-1 font-mono text-xs text-foreground"
        >
          {FRAME_RATE_PRESETS.map((p) => (
            <option key={p.label} value={p.label}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={onToggle}
        data-sequence-play
        className="inline-flex items-center gap-1.5 rounded-md border border-primary-border bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
      >
        {playing ? <Square size={12} aria-hidden /> : <Play size={12} aria-hidden />}
        {playing ? "Show frame" : "Play sequence"}
      </button>
    </div>
  );
}

/**
 * A frame of numbered stills (DPX, EXR, TIFF, PNG …): the picture, and when the
 * other frames are beside it, a Play button that plays them all as one clip. Frames
 * have no frame rate of their own, so it's picked here (24 to start).
 */
function FramePreview({ source, entry }: { source: Source; entry: Entry }) {
  const sequence = useQuery({
    queryKey: ["sequence", source.id, entry.ref.volumeId, entry.ref.path],
    queryFn: () => source.sequence(entry.ref),
    staleTime: Infinity,
    retry: false,
  });
  const [rate, setRate] = useState<Rate>(DEFAULT_SEQUENCE_RATE);
  const [playing, setPlaying] = useState(false);
  const info = sequence.data ?? null;

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="relative min-h-0 flex-1">
        {playing && info ? (
          <MediaPreview
            key={`${rate.num}/${rate.den}`}
            source={source}
            entry={entry}
            sequenceRate={rate}
            autoPlay
          />
        ) : (
          <ImagePreview source={source} entry={entry} />
        )}
      </div>
      {info && (
        <SequenceBar
          info={info}
          rate={rate}
          onRate={setRate}
          playing={playing}
          onToggle={() => setPlaying((on) => !on)}
        />
      )}
    </div>
  );
}

/**
 * The picture or the player for the selected item. Reacts to selection only:
 * nothing loads until something is selected, and changing the selection
 * stops whatever was playing.
 */
export function PreviewPanel({ source, entry }: PreviewPanelProps) {
  if (!entry) return <Message kind="other" title="Nothing selected" />;
  const key = `${entry.ref.volumeId}:${entry.ref.path}`;
  // Numbered stills (and DPX, which Maiden counts as video) show as a picture that can play its sequence.
  if ((entry.kind === "image" || entry.kind === "video") && isFrameName(entry.name)) {
    return <FramePreview key={key} source={source} entry={entry} />;
  }
  if (entry.kind === "image") return <ImagePreview key={key} source={source} entry={entry} />;
  if (entry.kind === "video" || entry.kind === "audio") {
    return <MediaPreview key={key} source={source} entry={entry} />;
  }
  return <Message kind={entry.kind} title="No preview for this kind of item." />;
}
