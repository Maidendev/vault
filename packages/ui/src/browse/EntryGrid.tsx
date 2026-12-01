import { formatBytes, splitExt, type Entry } from "@maiden-vault/core";
import { EntryIcon } from "../icons";
import { KIND_LABELS, cx } from "../util";

interface EntryCardProps {
  entry: Entry;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}

/** The tag in the corner of a card: the extension for now, the codec once files are probed. */
function tagFor(entry: Entry): string | null {
  if (entry.kind === "folder") return null;
  if (entry.package) return entry.package.type;
  const { ext } = splitExt(entry.name);
  return ext ? ext.slice(1).toUpperCase() : null;
}

function EntryCard({ entry, selected, onSelect, onOpen, onMenu }: EntryCardProps) {
  const isFolder = entry.kind === "folder";
  const tag = tagFor(entry);
  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onOpen}
      onContextMenu={(event) => {
        // Only folders have a menu so far; files keep the default (nothing).
        if (!isFolder) return;
        event.preventDefault();
        onMenu(event.clientX, event.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onOpen();
        }
      }}
      title={entry.name}
      data-entry-name={entry.name}
      data-entry-kind={entry.kind}
      aria-pressed={selected}
      className={cx(
        "flex flex-col overflow-hidden rounded-[10px] border-2 bg-card p-0 text-left",
        selected ? "border-ring" : "border-card-border hover:border-border",
      )}
    >
      <span className="relative flex aspect-video w-full items-center justify-center bg-black/30">
        <EntryIcon
          kind={entry.kind}
          size={32}
          className={isFolder ? "text-primary-text" : "text-muted-foreground"}
        />
        {tag && (
          <span className="absolute left-[7px] top-[7px] rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            {tag}
          </span>
        )}
      </span>
      <span className="flex w-full flex-col gap-[5px] px-2.5 pb-2.5 pt-[9px]">
        <span className="truncate font-mono text-[11.5px]">{entry.name}</span>
        <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{KIND_LABELS[entry.kind]}</span>
          {entry.size !== null && <span className="ml-auto">{formatBytes(entry.size)}</span>}
        </span>
      </span>
    </button>
  );
}

interface EntryGridProps {
  entries: Entry[];
  selectedPath: string | null;
  onSelect: (entry: Entry) => void;
  /** Double-click or Enter. */
  onOpen: (entry: Entry) => void;
  /** Right-click (or the keyboard's menu key) on a folder. */
  onMenu: (entry: Entry, x: number, y: number) => void;
}

/** Cards for a folder's items. Not virtualised yet: the browser pages at 500 items. */
export function EntryGrid({ entries, selectedPath, onSelect, onOpen, onMenu }: EntryGridProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-4 p-[18px]">
      {entries.map((entry) => (
        <EntryCard
          key={entry.ref.path}
          entry={entry}
          selected={entry.ref.path === selectedPath}
          onSelect={() => onSelect(entry)}
          onOpen={() => onOpen(entry)}
          onMenu={(x, y) => onMenu(entry, x, y)}
        />
      ))}
    </div>
  );
}
