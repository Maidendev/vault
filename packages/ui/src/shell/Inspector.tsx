import { formatBytes, type Entry, type Volume } from "@maiden-vault/core";
import type { ReactNode } from "react";
import { EntryIcon } from "../icons";
import { KIND_LABELS, cx, formatDate } from "../util";

interface InspectorProps {
  entry: Entry | null;
  /** The volume the entry is on, for showing where it lives. */
  volume: Volume | null;
}

function Row({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cx("m-0 min-w-0 break-words", mono && "font-mono")}>{children}</dd>
    </>
  );
}

const TAB = "border-0 bg-transparent px-2.5 py-2 text-xs font-semibold";

/**
 * Preview and details for the selected item. The player, Notes and QC arrive
 * in later phases; today it shows what the file system knows.
 */
export function Inspector({ entry, volume }: InspectorProps) {
  return (
    <div className="flex flex-col">
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-black/35 text-muted-foreground">
        {entry ? <EntryIcon kind={entry.kind} size={34} /> : null}
        <span className="text-xs">{entry ? "No preview yet" : "Nothing selected"}</span>
      </div>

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
        <dl className="m-0 grid grid-cols-[112px_1fr] gap-x-2.5 gap-y-[7px] px-3.5 py-3 text-xs">
          <Row label="Kind">{KIND_LABELS[entry.kind]}</Row>
          <Row label="Size">{entry.size === null ? "—" : formatBytes(entry.size)}</Row>
          <Row label="Modified">{formatDate(entry.mtime)}</Row>
          <Row label="Created">{formatDate(entry.ctime)}</Row>
          <Row label="Drive">{volume ? volume.name : "—"}</Row>
          <Row label="Path" mono>
            {entry.ref.path}
          </Row>
        </dl>
      ) : (
        <p className="m-0 px-3.5 py-3 text-xs text-muted-foreground">
          Select a file or folder to see its details.
        </p>
      )}
    </div>
  );
}
