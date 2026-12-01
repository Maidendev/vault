import { hasPoster, thumbSizeFor, type Entry, type Source } from "@maiden-vault/core";
import { useEffect, useState } from "react";
import { EntryIcon } from "../icons";
import { cx } from "../util";

interface ThumbProps {
  source: Source;
  entry: Entry;
  /** How wide the picture is shown, in CSS pixels; picks a sharp-enough picture size. */
  width: number;
  iconSize: number;
}

/**
 * What fills the top of a card: the file's own picture when it has one, and
 * the kind's icon while it loads or when there isn't one. The picture is only
 * asked for after the card has stayed on screen for a beat, so scrolling fast
 * through thousands of files doesn't ask for thousands of pictures.
 */
export function Thumb({ source, entry, width, iconSize }: ThumbProps) {
  const isFolder = entry.kind === "folder";
  const wantsPicture = hasPoster(entry.kind) && !entry.offline;
  const tier = thumbSizeFor(width, window.devicePixelRatio);
  const [url, setUrl] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!wantsPicture) return;
    let live = true;
    const timer = window.setTimeout(() => {
      source
        .thumb(entry.ref, tier)
        .then((next) => {
          if (live) setUrl(next);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    }, 90);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [source, entry.ref, tier, wantsPicture]);

  const showing = url !== null && loadedUrl === url && !failed;
  return (
    <>
      {!showing && (
        <span className="absolute inset-0 flex items-center justify-center">
          <EntryIcon
            kind={entry.kind}
            size={iconSize}
            className={isFolder ? "text-primary-text" : "text-muted-foreground"}
          />
        </span>
      )}
      {url !== null && !failed && (
        <img
          src={url}
          alt=""
          draggable={false}
          decoding="async"
          data-thumb
          onLoad={() => setLoadedUrl(url)}
          onError={() => setFailed(true)}
          className={cx(
            "absolute inset-0 h-full w-full object-contain transition-opacity duration-150",
            showing ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </>
  );
}
