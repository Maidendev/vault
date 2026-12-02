import {
  formatBytes,
  parentRelPath,
  splitExt,
  type Entry,
  type SelectModifiers,
  type Source,
} from "@maiden-vault/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { EntryIcon } from "../icons";
import { KIND_LABELS, cx, formatDate } from "../util";
import { CARD_WIDTHS, clampStep } from "./sizes";
import { Thumb } from "./Thumb";

// The Files area: a grid of cards, or, at the slider's far end, one line per
// file. Only the rows on screen exist (so a folder of 50k files scrolls as
// smoothly as one of 50), the columns follow the width of the area, and the
// cards stretch a little so every row is full.

const GAP = 14;
const PAD = 14;
const LIST_ROW = 28;
const LIST_PAD = 4;
/** Below this card width the card shows only the name; there's no room for more. */
const COMPACT_BELOW = 130;
/** Space under the picture, borders included: name and details, or just the name. */
const META_FULL = 60;
const META_COMPACT = 32;
/** The list drops columns as the area narrows, until only the name is left. */
const LIST_SHOWS_SIZE = 420;
const LIST_SHOWS_KIND = 560;
const LIST_SHOWS_DATE = 760;
const WHEEL_NOTCH = 48;

/** The tag in the corner of a card: the extension for now, the codec once files are probed. */
function tagFor(entry: Entry): string | null {
  if (entry.kind === "folder") return null;
  if (entry.package) return entry.package.type;
  const { ext } = splitExt(entry.name);
  return ext ? ext.slice(1).toUpperCase() : null;
}

interface ItemHandlers {
  onSelect: (entry: Entry, mods: SelectModifiers) => void;
  onOpen: (entry: Entry) => void;
  onMenu: (entry: Entry, x: number, y: number) => void;
}

/** Ctrl (Cmd on a Mac) toggles one item; Shift extends a range. */
const modifiersOf = (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => ({
  toggle: event.ctrlKey || event.metaKey,
  range: event.shiftKey,
});

/** Where a search result lives, shown where a listing shows the kind. */
function locationOf(entry: Entry): string {
  const parent = parentRelPath(entry.ref.path);
  return parent === "" ? "Top of the drive" : parent;
}

interface CardProps extends ItemHandlers {
  entry: Entry;
  index: number;
  selected: boolean;
  /** Show the folder an item is in (search results) instead of its kind. */
  showLocation: boolean;
  source: Source;
  width: number;
  thumbHeight: number;
  height: number;
  compact: boolean;
  /** Start an operating-system drag of this item (set only when something can receive it). */
  onDragOut?: (entry: Entry) => void;
}

const EntryCard = memo(function EntryCard({
  entry,
  index,
  selected,
  showLocation,
  source,
  width,
  thumbHeight,
  height,
  compact,
  onDragOut,
  onSelect,
  onOpen,
  onMenu,
}: CardProps) {
  const tag = tagFor(entry);
  return (
    <div
      role="option"
      id={`entry-${index}`}
      aria-selected={selected}
      title={showLocation ? `${entry.name}\n${locationOf(entry)}` : entry.name}
      data-entry-name={entry.name}
      data-entry-kind={entry.kind}
      data-entry-path={entry.ref.path}
      draggable={onDragOut !== undefined}
      onDragStart={(event) => {
        // The page doesn't drag; the app starts a real drag of the real files.
        event.preventDefault();
        onDragOut?.(entry);
      }}
      style={{ height }}
      onClick={(event) => onSelect(entry, modifiersOf(event))}
      onDoubleClick={() => onOpen(entry)}
      onContextMenu={(event: MouseEvent) => {
        event.preventDefault();
        onMenu(entry, event.clientX, event.clientY);
      }}
      className={cx(
        "flex min-w-0 cursor-default select-none flex-col overflow-hidden rounded-[10px] border-2 bg-card text-left",
        selected ? "border-ring" : "border-card-border hover:border-border",
        "data-[drop-target=true]:border-ring data-[drop-target=true]:bg-selected",
      )}
    >
      <div
        className="relative w-full shrink-0 overflow-hidden bg-black/30"
        style={{ height: thumbHeight }}
      >
        <Thumb source={source} entry={entry} width={width} iconSize={compact ? 22 : 32} />
        {tag && !compact && (
          <span className="absolute left-[7px] top-[7px] rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            {tag}
          </span>
        )}
      </div>
      <div
        className={cx(
          "flex min-h-0 min-w-0 flex-1 flex-col justify-center overflow-hidden",
          compact ? "gap-0 px-1.5" : "gap-[5px] px-2.5",
        )}
      >
        <span className="truncate font-mono text-[11.5px]">{entry.name}</span>
        {!compact && (
          <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <span className="truncate">
              {showLocation ? locationOf(entry) : KIND_LABELS[entry.kind]}
            </span>
            {entry.size !== null && (
              <span className="ml-auto shrink-0">{formatBytes(entry.size)}</span>
            )}
          </span>
        )}
      </div>
    </div>
  );
});

interface RowProps extends ItemHandlers {
  entry: Entry;
  index: number;
  selected: boolean;
  showLocation: boolean;
  showSize: boolean;
  showKind: boolean;
  showDate: boolean;
  onDragOut?: (entry: Entry) => void;
}

const EntryRow = memo(function EntryRow({
  entry,
  index,
  selected,
  showLocation,
  showSize,
  showKind,
  showDate,
  onDragOut,
  onSelect,
  onOpen,
  onMenu,
}: RowProps) {
  return (
    <div
      role="option"
      id={`entry-${index}`}
      aria-selected={selected}
      title={showLocation ? `${entry.name}\n${locationOf(entry)}` : entry.name}
      data-entry-name={entry.name}
      data-entry-kind={entry.kind}
      data-entry-path={entry.ref.path}
      draggable={onDragOut !== undefined}
      onDragStart={(event) => {
        event.preventDefault();
        onDragOut?.(entry);
      }}
      onClick={(event) => onSelect(entry, modifiersOf(event))}
      onDoubleClick={() => onOpen(entry)}
      onContextMenu={(event: MouseEvent) => {
        event.preventDefault();
        onMenu(entry, event.clientX, event.clientY);
      }}
      className={cx(
        "flex h-full min-w-0 cursor-default select-none items-center gap-2 rounded-control px-2.5",
        selected ? "bg-selected text-selected-foreground" : "hover:bg-accent",
        "data-[drop-target=true]:bg-selected",
      )}
    >
      <EntryIcon
        kind={entry.kind}
        size={15}
        className={cx(
          "shrink-0",
          entry.kind === "folder" ? "text-primary-text" : !selected && "text-muted-foreground",
        )}
      />
      <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{entry.name}</span>
      {showKind && (
        <span
          className={cx(
            "shrink-0 truncate text-xs text-muted-foreground",
            showLocation ? "w-56" : "w-24",
          )}
        >
          {showLocation ? locationOf(entry) : KIND_LABELS[entry.kind]}
        </span>
      )}
      {showSize && (
        <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">
          {entry.size === null ? "" : formatBytes(entry.size)}
        </span>
      )}
      {showDate && (
        <span className="w-40 shrink-0 truncate text-xs text-muted-foreground">
          {formatDate(entry.mtime)}
        </span>
      )}
    </div>
  );
});

/** The size of an element, kept current (inside the scrollbar). */
function useBox(ref: RefObject<HTMLElement>) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () =>
      setBox((prev) =>
        prev.width === el.clientWidth && prev.height === el.clientHeight
          ? prev
          : { width: el.clientWidth, height: el.clientHeight },
      );
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return box;
}

interface EntryGridProps extends ItemHandlers {
  source: Source;
  entries: Entry[];
  /** Paths of every selected item. */
  selectedPaths: ReadonlySet<string>;
  /** The item the keyboard moves from (the last one clicked or arrived at). */
  focusPath: string | null;
  /** Show the folder each item is in instead of its kind: search results span folders. */
  showLocation?: boolean;
  /** The slider's step: 0 is the list, anything else is a card width (see sizes.ts). */
  sizeStep: number;
  onSizeStep: (step: number) => void;
  /** A click on empty space, or Escape. */
  onBackground: () => void;
  /** Ctrl+A. */
  onSelectAll: () => void;
  /** F2. */
  onRename?: () => void;
  /** The last rows are on screen: load more if there is more. */
  onNearEnd?: () => void;
  /** Start an operating-system drag of an item. Leave out where dragging out isn't possible. */
  onDragOut?: (entry: Entry) => void;
}

export function EntryGrid({
  source,
  entries,
  selectedPaths,
  focusPath,
  showLocation = false,
  sizeStep,
  onSizeStep,
  onSelect,
  onOpen,
  onMenu,
  onBackground,
  onSelectAll,
  onRename,
  onNearEnd,
  onDragOut,
}: EntryGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { width, height } = useBox(scrollRef);

  // Handlers change identity every render of the parent; cards must not.
  const latest = useRef({
    onSelect,
    onOpen,
    onMenu,
    onBackground,
    onSelectAll,
    onRename,
    onNearEnd,
    onSizeStep,
    onDragOut,
  });
  latest.current = {
    onSelect,
    onOpen,
    onMenu,
    onBackground,
    onSelectAll,
    onRename,
    onNearEnd,
    onSizeStep,
    onDragOut,
  };
  const select = useCallback(
    (entry: Entry, mods: SelectModifiers) => latest.current.onSelect(entry, mods),
    [],
  );
  const open = useCallback((entry: Entry) => latest.current.onOpen(entry), []);
  const dragOut = useCallback((entry: Entry) => latest.current.onDragOut?.(entry), []);
  const canDragOut = onDragOut !== undefined;
  const menu = useCallback(
    (entry: Entry, x: number, y: number) => latest.current.onMenu(entry, x, y),
    [],
  );

  // The geometry: how many columns fit, and how big each card then is.
  const wish = CARD_WIDTHS[clampStep(sizeStep)] ?? CARD_WIDTHS[1];
  const list = wish === 0;
  const inner = Math.max(0, width - PAD * 2);
  const cols = list ? 1 : Math.max(1, Math.floor((inner + GAP) / (wish + GAP)));
  const cardWidth = list ? inner : (inner - GAP * (cols - 1)) / cols;
  const compact = !list && cardWidth < COMPACT_BELOW;
  const thumbHeight = Math.round((cardWidth * 9) / 16);
  const cardHeight = thumbHeight + (compact ? META_COMPACT : META_FULL);
  const rowHeight = list ? LIST_ROW : cardHeight + GAP;
  const rowCount = Math.ceil(entries.length / cols);

  const virtualizer = useVirtualizer({
    count: width === 0 ? 0 : rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 4,
    paddingStart: list ? LIST_PAD : PAD,
    paddingEnd: list ? LIST_PAD : PAD,
  });
  const items = virtualizer.getVirtualItems();

  const selectedIndex =
    focusPath === null ? -1 : entries.findIndex((entry) => entry.ref.path === focusPath);

  // When the size or column count changes, keep what the person was looking at
  // in view: the focused item if it was on screen, otherwise the first item shown.
  const layoutKey = `${cols}:${Math.round(rowHeight)}`;
  const settledKey = useRef(layoutKey);
  const anchor = useRef({ index: 0, centred: false });
  if (settledKey.current === layoutKey && items.length > 0) {
    const selectedRow = selectedIndex >= 0 ? Math.floor(selectedIndex / cols) : -1;
    anchor.current = items.some((row) => row.index === selectedRow)
      ? { index: selectedIndex, centred: true }
      : { index: (items[0]?.index ?? 0) * cols, centred: false };
  }
  useLayoutEffect(() => {
    if (settledKey.current === layoutKey) return;
    settledKey.current = layoutKey;
    virtualizer.measure();
    virtualizer.scrollToIndex(Math.floor(anchor.current.index / cols), {
      align: anchor.current.centred ? "center" : "start",
    });
  });

  // Near the last rows: ask for the next page.
  const lastRow = items.at(-1)?.index ?? 0;
  useEffect(() => {
    if (rowCount > 0 && lastRow >= rowCount - 3) latest.current.onNearEnd?.();
  }, [lastRow, rowCount, entries.length]);

  // Ctrl + scroll wheel (or a trackpad pinch) changes the thumbnail size.
  const stepNow = useRef(sizeStep);
  stepNow.current = sizeStep;
  const wheelCarry = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      wheelCarry.current += event.deltaY;
      const notches = Math.trunc(Math.abs(wheelCarry.current) / WHEEL_NOTCH);
      if (notches === 0) return;
      const direction = Math.sign(wheelCarry.current);
      wheelCarry.current -= direction * notches * WHEEL_NOTCH;
      latest.current.onSizeStep(clampStep(stepNow.current - direction * notches));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const count = entries.length;
    if (count === 0) return;
    const pageRows = Math.max(1, Math.floor(height / rowHeight) - 1);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      latest.current.onSelectAll();
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      latest.current.onRename?.();
      return;
    }
    if (event.key === "Escape") {
      latest.current.onBackground();
      return;
    }
    let next: number;
    switch (event.key) {
      case "ArrowRight":
        if (list) return;
        next = selectedIndex + 1;
        break;
      case "ArrowLeft":
        if (list) return;
        next = selectedIndex - 1;
        break;
      case "ArrowDown":
        next = selectedIndex + cols;
        break;
      case "ArrowUp":
        next = selectedIndex - cols;
        break;
      case "PageDown":
        next = selectedIndex + cols * pageRows;
        break;
      case "PageUp":
        next = selectedIndex - cols * pageRows;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = count - 1;
        break;
      case "Enter": {
        const current = entries[selectedIndex];
        if (current) {
          event.preventDefault();
          latest.current.onOpen(current);
        }
        return;
      }
      default:
        return;
    }
    event.preventDefault();
    const to = selectedIndex < 0 ? 0 : Math.min(count - 1, Math.max(0, next));
    const entry = entries[to];
    if (!entry) return;
    // Shift + arrow extends the selection; a plain arrow moves it.
    latest.current.onSelect(entry, { toggle: false, range: event.shiftKey });
    virtualizer.scrollToIndex(Math.floor(to / cols), { align: "auto" });
  };

  const showSize = list && width >= LIST_SHOWS_SIZE;
  const showKind = list && width >= LIST_SHOWS_KIND;
  const showDate = list && width >= LIST_SHOWS_DATE;

  return (
    <div
      ref={scrollRef}
      role="listbox"
      aria-multiselectable="true"
      aria-label="Files"
      aria-activedescendant={selectedIndex >= 0 ? `entry-${selectedIndex}` : undefined}
      tabIndex={0}
      data-entry-count={entries.length}
      data-columns={cols}
      data-view={list ? "list" : "grid"}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (!(event.target as Element).closest('[role="option"]')) latest.current.onBackground();
      }}
      className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden outline-none focus-visible:outline-offset-[-2px]"
    >
      <div style={{ height: virtualizer.getTotalSize(), width: "100%", position: "relative" }}>
        {items.map((row) => (
          <div
            key={row.key}
            data-row={row.index}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: list ? LIST_ROW : cardHeight,
              transform: `translateY(${row.start}px)`,
              display: "grid",
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              columnGap: list ? 0 : GAP,
              padding: list ? "0 6px" : `0 ${PAD}px`,
            }}
          >
            {entries.slice(row.index * cols, row.index * cols + cols).map((entry, offset) => {
              const index = row.index * cols + offset;
              const selected = selectedPaths.has(entry.ref.path);
              return list ? (
                <EntryRow
                  key={entry.ref.path}
                  entry={entry}
                  index={index}
                  selected={selected}
                  showLocation={showLocation}
                  showSize={showSize}
                  showKind={showKind}
                  showDate={showDate}
                  onSelect={select}
                  onOpen={open}
                  onMenu={menu}
                  onDragOut={canDragOut ? dragOut : undefined}
                />
              ) : (
                <EntryCard
                  key={entry.ref.path}
                  entry={entry}
                  index={index}
                  selected={selected}
                  showLocation={showLocation}
                  source={source}
                  width={cardWidth}
                  thumbHeight={thumbHeight}
                  height={cardHeight}
                  compact={compact}
                  onSelect={select}
                  onOpen={open}
                  onMenu={menu}
                  onDragOut={canDragOut ? dragOut : undefined}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
