import {
  formatBytes,
  formatPercent,
  formatRate,
  formatTimeLeft,
  type TransferControl,
  type TransferProgress,
} from "@maiden-vault/core";
import { Pause, Play, X } from "lucide-react";
import { cx, formatCount, plural } from "../util";

// The progress card for a copy, move or delete: what Explorer shows, in Vault's own
// style. It sits bottom-right over the Files area and stays until the job ends.

interface Props {
  progress: TransferProgress;
  onControl: (action: TransferControl["action"]) => void;
  onDismiss: () => void;
}

const WORDS = {
  copy: { preparing: "Preparing to copy…", doing: "Copying" },
  move: { preparing: "Preparing to move…", doing: "Moving" },
  trash: { preparing: "Preparing to delete…", doing: "Deleting" },
} as const;

function titleOf(p: TransferProgress): string {
  const words = WORDS[p.kind];
  if (p.phase === "preparing") return words.preparing;
  const items = plural(p.itemsTotal, "item", "items");
  if (p.kind === "trash") return `Deleting ${items} from ${p.from}`;
  return `${words.doing} ${items} from ${p.from} to ${p.to}`;
}

export function TransferPanel({ progress: p, onControl, onDismiss }: Props) {
  const ended = p.phase === "done" || p.phase === "cancelled" || p.phase === "error";
  const fraction =
    p.bytesTotal > 0
      ? p.bytesDone / p.bytesTotal
      : p.itemsTotal > 0
        ? p.itemsDone / p.itemsTotal
        : 0;
  const percent = p.phase === "done" ? 1 : fraction;
  const remainingItems = Math.max(0, p.itemsTotal - p.itemsDone);
  const remainingBytes = Math.max(0, p.bytesTotal - p.bytesDone);
  const paused = p.phase === "paused";

  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute bottom-12 right-4 z-30 w-[min(440px,calc(100%-32px))] rounded-card border border-popover-border bg-popover p-3.5 text-popover-foreground shadow-2xl shadow-black/60"
      data-transfer-panel
      data-phase={p.phase}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs text-muted-foreground" title={titleOf(p)}>
            {titleOf(p)}
          </div>
          <div className="mt-0.5 text-[15px] font-bold">
            {ended
              ? p.phase === "done"
                ? "Finished"
                : p.phase === "cancelled"
                  ? "Cancelled"
                  : "Stopped"
              : paused
                ? `Paused: ${formatPercent(percent)}`
                : `${formatPercent(percent)} complete`}
          </div>
        </div>
        {!ended && p.phase !== "preparing" && p.kind !== "trash" && (
          <button
            type="button"
            title={paused ? "Resume" : "Pause"}
            aria-label={paused ? "Resume" : "Pause"}
            onClick={() => onControl(paused ? "resume" : "pause")}
            className="flex h-7 w-7 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {paused ? (
              <Play size={14} aria-hidden="true" />
            ) : (
              <Pause size={14} aria-hidden="true" />
            )}
          </button>
        )}
        <button
          type="button"
          title={ended ? "Close" : "Cancel"}
          aria-label={ended ? "Close" : "Cancel"}
          onClick={() => (ended ? onDismiss() : onControl("cancel"))}
          className="flex h-7 w-7 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent * 100)}
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-accent"
      >
        <div
          className={cx(
            "h-full rounded-full transition-[width] duration-200",
            p.phase === "error" ? "bg-error-text" : paused ? "bg-muted-foreground" : "bg-primary",
          )}
          style={{ width: `${Math.round(percent * 1000) / 10}%` }}
        />
      </div>

      {ended && p.message !== "" ? (
        <p
          className={cx(
            "m-0 mt-2.5 text-xs leading-relaxed",
            p.phase === "error" ? "text-error-text" : "text-foreground",
          )}
        >
          {p.message}
        </p>
      ) : (
        <dl className="m-0 mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          {p.kind !== "trash" && p.bytesTotal > 0 && (
            <>
              <dt className="text-muted-foreground">Speed</dt>
              <dd className="m-0">
                {paused || p.bytesPerSecond === 0 ? "—" : formatRate(p.bytesPerSecond)}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Name</dt>
          <dd className="m-0 truncate font-mono" title={p.current}>
            {p.current || "—"}
          </dd>
          {p.bytesTotal > 0 && (
            <>
              <dt className="text-muted-foreground">Time remaining</dt>
              <dd className="m-0">{paused ? "Paused" : formatTimeLeft(p.secondsLeft)}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Items remaining</dt>
          <dd className="m-0">
            {formatCount(remainingItems)}
            {p.bytesTotal > 0 ? ` (${formatBytes(remainingBytes)})` : ""}
          </dd>
        </dl>
      )}
    </div>
  );
}
