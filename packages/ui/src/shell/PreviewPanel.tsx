import type { Entry, EntryKind, Source, ThumbSize } from "@maiden-vault/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { EntryIcon } from "../icons";
import { cx } from "../util";

interface PreviewPanelProps {
  source: Source;
  entry: Entry | null;
}

function Message({ kind, title, detail }: { kind: EntryKind; title: string; detail?: string }) {
  return (
    <div
      role="status"
      className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground"
    >
      <EntryIcon kind={kind} size={30} />
      <span className="text-xs">{title}</span>
      {detail && <span className="max-w-[320px] text-[11px] leading-snug">{detail}</span>}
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

/**
 * Video and audio, played in the panel when the window can decode them. When
 * it can't (ProRes, DNxHR, MXF and some HEVC need a proxy) the file's picture
 * is shown with a plain explanation instead of a broken player.
 */
function MediaPreview({ source, entry }: { source: Source; entry: Entry }) {
  const plan = useQuery({
    queryKey: ["playable", source.id, entry.ref.volumeId, entry.ref.path],
    queryFn: () => source.playable(entry.ref),
    staleTime: Infinity,
  });
  const isVideo = entry.kind === "video";
  const poster = usePicture(source, entry, "large", isVideo);
  const [broken, setBroken] = useState(false);

  const url = plan.data?.kind === "native" ? plan.data.url : null;

  let body: ReactNode;
  if (plan.isPending) {
    body = <Message kind={entry.kind} title="Getting ready…" />;
  } else if (url && !broken) {
    body = isVideo ? (
      <video
        key={url}
        src={url}
        poster={poster.url ?? undefined}
        controls
        preload="metadata"
        data-preview-video
        onError={() => setBroken(true)}
        className="absolute inset-0 h-full w-full bg-black object-contain"
      />
    ) : (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-4">
        <EntryIcon kind="audio" size={34} className="text-muted-foreground" />
        <audio
          key={url}
          src={url}
          controls
          preload="metadata"
          data-preview-audio
          onError={() => setBroken(true)}
          className="w-full max-w-[420px]"
        />
      </div>
    );
  } else {
    body = (
      <>
        {poster.url && !poster.failed && (
          <img
            src={poster.url}
            alt=""
            draggable={false}
            onError={poster.fail}
            className="absolute inset-0 h-full w-full object-contain opacity-35"
          />
        )}
        <div className="absolute inset-0 flex items-center justify-center">
          <Message
            kind={entry.kind}
            title="This format can't be played in Maiden Vault yet."
            detail="A proxy for ProRes, DNxHR, MXF and some HEVC files is coming with the full player."
          />
        </div>
      </>
    );
  }
  return <div className="absolute inset-0 bg-black/35">{body}</div>;
}

/**
 * The picture or the player for the selected item. Reacts to selection only:
 * nothing loads until something is selected, and changing the selection
 * stops whatever was playing.
 */
export function PreviewPanel({ source, entry }: PreviewPanelProps) {
  if (!entry) return <Message kind="other" title="Nothing selected" />;
  const key = `${entry.ref.volumeId}:${entry.ref.path}`;
  if (entry.kind === "image") return <ImagePreview key={key} source={source} entry={entry} />;
  if (entry.kind === "video" || entry.kind === "audio") {
    return <MediaPreview key={key} source={source} entry={entry} />;
  }
  return <Message kind={entry.kind} title="No preview for this kind of item." />;
}
