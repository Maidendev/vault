import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "../util";

interface SplitterProps {
  /** "vertical" is a vertical line you drag left and right; "horizontal" is a line you drag up and down. */
  orientation: "vertical" | "horizontal";
  label: string;
  /** For screen readers: the size being changed, and its limits. */
  value: number;
  min: number;
  max: number;
  /** A drag began: remember where everything is. */
  onDragStart: () => void;
  /** Pixels moved since the drag began; right and down are positive. */
  onDrag: (delta: number) => void;
  /** An arrow key, in pixels; right and down are positive. */
  onNudge: (delta: number) => void;
  onReset: () => void;
  /** Which edge this is, for tests. */
  edge: string;
}

const KEY_STEP = 16;

/**
 * The line between two panels. Drag it, or focus it and use the arrow keys
 * (Shift for bigger steps); double-click puts the panel back to its starting
 * size. It takes no room itself: a wide invisible grip straddles the line.
 */
export function Splitter({
  orientation,
  label,
  value,
  min,
  max,
  onDragStart,
  onDrag,
  onNudge,
  onReset,
  edge,
}: SplitterProps) {
  const vertical = orientation === "vertical";
  const start = useRef<number | null>(null);
  const position = (event: PointerEvent) => (vertical ? event.clientX : event.clientY);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = position(event);
    onDragStart();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (start.current !== null) onDrag(position(event) - start.current);
  };
  const stop = () => {
    start.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = vertical ? "ArrowRight" : "ArrowDown";
    const backward = vertical ? "ArrowLeft" : "ArrowUp";
    if (event.key !== forward && event.key !== backward) return;
    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
    onNudge(event.key === forward ? step : -step);
  };

  return (
    <div className={cx("relative z-10 shrink-0", vertical ? "w-0 self-stretch" : "h-0 w-full")}>
      <div
        role="separator"
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-label={label}
        aria-valuenow={Math.round(value)}
        aria-valuemin={min}
        aria-valuemax={Math.max(min, Math.round(max))}
        tabIndex={0}
        data-splitter={edge}
        title="Drag to resize · double-click to reset"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        onDoubleClick={onReset}
        onKeyDown={onKeyDown}
        className={cx(
          "absolute touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none active:bg-primary/60",
          vertical
            ? "inset-y-0 -left-[3px] w-[7px] cursor-col-resize"
            : "inset-x-0 -top-[3px] h-[7px] cursor-row-resize",
        )}
      />
    </div>
  );
}
