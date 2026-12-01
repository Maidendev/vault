import { relPathSegments, type Volume } from "@maiden-vault/core";
import { VolumeIcon } from "../icons";
import { cx } from "../util";

interface BreadcrumbProps {
  volume: Volume | null;
  /** Volume-relative path of the folder on show. */
  path: string;
  /** Open the volume root ("") or one of the folders above. */
  onOpen: (path: string) => void;
}

const CRUMB = "rounded px-1 py-0.5 hover:bg-accent hover:text-foreground";

/** Volume icon › folder › folder; every part but the last opens that folder. */
export function Breadcrumb({ volume, path, onOpen }: BreadcrumbProps) {
  if (!volume) {
    return (
      <nav aria-label="Path" className="text-[13px] text-muted-foreground">
        Choose a drive
      </nav>
    );
  }
  const segments = relPathSegments(path);
  const atRoot = segments.length === 0;

  return (
    <nav
      aria-label="Path"
      className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[13px] text-muted-foreground"
    >
      <button
        type="button"
        onClick={() => onOpen("")}
        aria-current={atRoot ? "page" : undefined}
        className={cx(
          CRUMB,
          "flex items-center gap-1.5",
          atRoot && "font-semibold text-foreground",
        )}
      >
        <VolumeIcon kind={volume.kind} size={14} />
        {volume.name}
      </button>
      {segments.map((name, i) => {
        const last = i === segments.length - 1;
        const target = segments.slice(0, i + 1).join("/");
        return (
          <span key={target} className="flex items-center gap-1">
            <span aria-hidden="true">›</span>
            <button
              type="button"
              onClick={() => onOpen(target)}
              aria-current={last ? "page" : undefined}
              className={cx(CRUMB, last && "font-semibold text-foreground")}
            >
              {name}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
