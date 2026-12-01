import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface PanelSize {
  /** Where this viewer's width is remembered. */
  storageKey: string;
  initial: number;
  min: number;
  max: number;
}

const clamp = (value: number, size: PanelSize) =>
  Math.min(size.max, Math.max(size.min, Math.round(value)));

function remembered(size: PanelSize): number {
  try {
    const raw = window.localStorage.getItem(size.storageKey);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? clamp(value, size) : size.initial;
  } catch {
    return size.initial;
  }
}

/** A side panel's width in pixels, remembered between sessions on this computer. */
export function usePanelWidth(size: PanelSize): [number, (width: number) => void] {
  const [width, setWidthState] = useState(() => remembered(size));
  const setWidth = useCallback(
    (next: number) => {
      const value = clamp(next, size);
      setWidthState(value);
      try {
        window.localStorage.setItem(size.storageKey, String(value));
      } catch {
        // Storage is unavailable; the width still applies until the window closes.
      }
    },
    [size],
  );
  return [width, setWidth];
}

interface ResizeHandleProps {
  label: string;
  width: number;
  size: PanelSize;
  /** Which edge of its panel the handle is on: dragging away from the panel makes it wider. */
  edge: "right" | "left";
  onResize: (width: number) => void;
}

const KEY_STEP = 16;

/**
 * The draggable edge between two panels. Drag it, or focus it and use the
 * arrow keys; double-click puts the panel back to its starting width. Only
 * shown when the panels sit side by side.
 */
export function ResizeHandle({ label, width, size, edge, onResize }: ResizeHandleProps) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const grow = edge === "right" ? 1 : -1;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onResize(drag.current.width + (event.clientX - drag.current.x) * grow);
  };
  const stop = () => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    onResize(width + (event.key === "ArrowRight" ? KEY_STEP : -KEY_STEP) * grow);
  };

  return (
    <div className="relative z-10 hidden w-0 shrink-0 lg:block">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={size.min}
        aria-valuemax={size.max}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        onDoubleClick={() => onResize(size.initial)}
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 -left-[3px] w-[7px] cursor-col-resize touch-none hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none active:bg-primary/60"
      />
    </div>
  );
}
