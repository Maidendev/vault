import { formatBytes, usedPercent, type Volume } from "@maiden-vault/core";
import { VolumeIcon } from "../icons";
import { cx } from "../util";

interface VolumeRowProps {
  volume: Volume;
  selected: boolean;
  onOpen: () => void;
  /** Right-click on the drive. */
  onMenu?: (x: number, y: number) => void;
}

/** One drive in the sidebar: icon, name, free space, and a usage bar when the size is known. */
export function VolumeRow({ volume, selected, onOpen, onMenu }: VolumeRowProps) {
  const used = usedPercent(volume.totalBytes, volume.freeBytes);
  const free = volume.freeBytes === null ? null : `${formatBytes(volume.freeBytes)} free`;
  const detail = [
    volume.mountPath,
    volume.totalBytes === null ? null : `${formatBytes(volume.totalBytes)} total`,
    used === null ? null : `${used.toFixed(1)}% used`,
    volume.readOnly ? "read-only" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      onClick={onOpen}
      onContextMenu={
        onMenu
          ? (event) => {
              event.preventDefault();
              onMenu(event.clientX, event.clientY);
            }
          : undefined
      }
      title={detail}
      data-volume-id={volume.id}
      data-volume-kind={volume.kind}
      aria-current={selected ? "true" : undefined}
      className={cx(
        "flex w-full flex-col gap-[5px] rounded-control px-2 py-1.5 text-left",
        selected ? "bg-selected text-selected-foreground" : "hover:bg-accent",
      )}
    >
      <span className="flex w-full items-center gap-2">
        <VolumeIcon
          kind={volume.kind}
          className={cx(
            "shrink-0",
            !selected && (volume.kind === "cloud" ? "text-cloud" : "text-muted-foreground"),
          )}
        />
        <span className="min-w-0 truncate">{volume.name}</span>
        {free && (
          <span
            className={cx(
              "ml-auto shrink-0 pl-1 text-[11px]",
              !selected && "text-muted-foreground",
            )}
          >
            {free}
          </span>
        )}
      </span>
      {used !== null && (
        <span
          className={cx(
            "block h-[3px] w-full rounded-sm",
            selected ? "bg-selected-track" : "bg-track",
          )}
          aria-hidden="true"
        >
          <span
            className={cx("block h-[3px] rounded-sm", selected ? "bg-selected-bar" : "bg-bar")}
            style={{ width: `${used}%` }}
          />
        </span>
      )}
    </button>
  );
}
