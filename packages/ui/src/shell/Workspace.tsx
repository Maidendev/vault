import {
  DOCK_SIDES,
  DOCK_SIZE,
  PANEL_TITLES,
  dockOf,
  movePanel,
  setDockSize,
  setPanelHidden,
  setWeights,
  visiblePanels,
  type DockSide,
  type Layout,
  type PanelId,
} from "@maiden-vault/core";
import { Ellipsis, GripVertical, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { cx } from "../util";
import { ContextMenu, type MenuItem, type MenuState } from "./ContextMenu";
import { Splitter } from "./Splitter";

export interface PanelSpec {
  icon: ReactNode;
  /** Locations sit on the sidebar shade; the rest on the card shade. */
  tone: "sidebar" | "card";
  content: ReactNode;
}

interface WorkspaceProps {
  layout: Layout;
  /** Changes are passed as updates so a drag never works from a stale layout. */
  onLayout: (update: (layout: Layout) => Layout) => void;
  panels: Record<PanelId, PanelSpec>;
  /** The Files area, always in the middle. */
  children: ReactNode;
}

/** The Files area never gets squeezed below this; docks give way first. */
const CENTER_MIN = 96;
/** A stacked panel never gets dragged smaller than this. */
const PANEL_MIN = 60;
const DRAG_THRESHOLD = 5;

const SIDE_LABEL: Readonly<Record<DockSide, string>> = {
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
};
/** Which way the pointer moves (right or down is positive) to make each dock bigger. */
const GROW: Readonly<Record<DockSide, 1 | -1>> = { left: 1, top: 1, right: -1, bottom: -1 };
const EDGE_BORDER: Readonly<Record<DockSide, string>> = {
  left: "border-r",
  right: "border-l",
  top: "border-b",
  bottom: "border-t",
};
const OTHER_SIDE: Readonly<Record<DockSide, DockSide>> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface DragState {
  id: PanelId;
  x: number;
  y: number;
  target: DockSide | null;
  zones: Record<DockSide, Rect>;
}

const ICON_BUTTON =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded-control border-0 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground";

interface PanelFrameProps {
  id: PanelId;
  spec: PanelSpec;
  weight: number;
  /** The line drawn between this panel and the one before it. */
  separator: string;
  onHeaderDown: (id: PanelId, event: ReactPointerEvent<HTMLElement>) => void;
  onOptions: (id: PanelId, x: number, y: number) => void;
  onHide: (id: PanelId) => void;
}

function PanelFrame({
  id,
  spec,
  weight,
  separator,
  onHeaderDown,
  onOptions,
  onHide,
}: PanelFrameProps) {
  const title = PANEL_TITLES[id];
  return (
    <section
      aria-label={title}
      data-panel={id}
      style={{ flex: `${weight} 1 0%` }}
      className={cx(
        "flex min-h-[60px] min-w-[80px] flex-col overflow-hidden",
        spec.tone === "sidebar"
          ? "bg-sidebar text-sidebar-foreground"
          : "bg-card text-card-foreground",
        separator,
      )}
    >
      <header
        data-panel-header={id}
        onPointerDown={(event) => onHeaderDown(id, event)}
        title="Drag to move this panel"
        className="flex h-8 shrink-0 cursor-grab select-none items-center gap-1 border-b border-card-border pl-1.5 pr-1 text-muted-foreground active:cursor-grabbing"
      >
        <GripVertical size={14} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.08em]">
          {title}
        </span>
        <button
          type="button"
          aria-label={`${title} panel options`}
          className={ICON_BUTTON}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            onOptions(id, box.left, box.bottom + 4);
          }}
        >
          <Ellipsis size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`Hide ${title}`}
          className={ICON_BUTTON}
          onClick={() => onHide(id)}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-auto">{spec.content}</div>
    </section>
  );
}

/**
 * The area under the top bar: the Files area in the middle and the panels
 * docked around it (see packages/core/src/layout.ts for the rules). Every
 * panel has a header you can grab and drop on the left, right, top or bottom
 * of the window; its "…" menu does the same without dragging. The line between
 * a dock and the Files area, and between two stacked panels, drags too.
 */
export function Workspace({ layout, onLayout, panels, children }: WorkspaceProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const [drag, setDrag] = useState<DragState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);

  // ----- Dragging a panel to another edge -----

  const beginPanelDrag = (id: PanelId, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    const root = rootRef.current;
    const center = centerRef.current;
    if (!root || !center) return;
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    let moving = false;
    let zones: Record<DockSide, Rect> | null = null;

    const targetAt = (x: number, y: number): DockSide | null => {
      const box = root.getBoundingClientRect();
      const fx = (x - box.left) / box.width;
      const fy = (y - box.top) / box.height;
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
      if (fx < 0.2) return "left";
      if (fx > 0.8) return "right";
      if (fy > 0.62) return "bottom";
      if (fy < 0.2) return "top";
      return null;
    };

    const measureZones = (): Record<DockSide, Rect> => {
      const box = root.getBoundingClientRect();
      const mid = center.getBoundingClientRect();
      const sizes = layoutRef.current.docks;
      const across = (side: DockSide) => Math.min(sizes[side].size, box.width * 0.45);
      const down = (side: DockSide) => Math.min(sizes[side].size, box.height * 0.45);
      return {
        left: { left: 0, top: 0, width: across("left"), height: box.height },
        right: {
          left: box.width - across("right"),
          top: 0,
          width: across("right"),
          height: box.height,
        },
        top: { left: mid.left - box.left, top: 0, width: mid.width, height: down("top") },
        bottom: {
          left: mid.left - box.left,
          top: box.height - down("bottom"),
          width: mid.width,
          height: down("bottom"),
        },
      };
    };

    const onMove = (e: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return;
        moving = true;
        zones = measureZones();
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
      }
      if (zones) {
        setDrag({ id, x: e.clientX, y: e.clientY, target: targetAt(e.clientX, e.clientY), zones });
      }
    };
    const finish = (drop: PointerEvent | null) => {
      cancelDrag.current?.();
      cancelDrag.current = null;
      const target = drop && moving ? targetAt(drop.clientX, drop.clientY) : null;
      if (target) onLayout((l) => movePanel(l, id, target));
      setDrag(null);
    };
    const onUp = (e: PointerEvent) => finish(e);
    const onCancel = () => finish(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    cancelDrag.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  };

  const openOptions = (id: PanelId, x: number, y: number) => {
    const current = dockOf(layoutRef.current, id);
    const moves: MenuItem[] = DOCK_SIDES.filter((side) => side !== current).map((side) => ({
      label: `Move to ${SIDE_LABEL[side]}`,
      onSelect: () => onLayout((l) => movePanel(l, id, side)),
    }));
    setMenu({
      x,
      y,
      items: [
        ...moves,
        {
          label: `Hide ${PANEL_TITLES[id]}`,
          onSelect: () => onLayout((l) => setPanelHidden(l, id, true)),
        },
      ],
    });
  };
  const hidePanel = (id: PanelId) => onLayout((l) => setPanelHidden(l, id, true));

  // ----- Resizing a dock, and the line between stacked panels -----

  const dockStart = useRef({ size: 0, max: 0 });
  const splitStart = useRef({ a: 0, b: 0, wa: 1, wb: 1 });

  const renderDock = (side: DockSide): ReactNode => {
    const ids = visiblePanels(layout, side);
    if (ids.length === 0) return null;
    const columnDock = side === "left" || side === "right";
    const size = layout.docks[side].size;
    const limits = DOCK_SIZE[side];

    /** The most this dock can take: what's left after the Files area's minimum and the opposite dock. */
    const roomFor = (current: Layout) => {
      const root = rootRef.current;
      const center = centerRef.current;
      if (!root || !center) return Number.POSITIVE_INFINITY;
      const other = OTHER_SIDE[side];
      const otherSize = visiblePanels(current, other).length > 0 ? current.docks[other].size : 0;
      return (columnDock ? root.clientWidth : center.clientHeight) - CENTER_MIN - otherSize;
    };

    const panelsInDock = ids.flatMap((id, index) => {
      const frame = (
        <PanelFrame
          key={id}
          id={id}
          spec={panels[id]}
          weight={layout.weights[id]}
          separator={
            index === 0
              ? ""
              : columnDock
                ? "border-t border-card-border"
                : "border-l border-card-border"
          }
          onHeaderDown={beginPanelDrag}
          onOptions={openOptions}
          onHide={hidePanel}
        />
      );
      const previous = ids[index - 1];
      if (previous === undefined) return [frame];

      const measure = () => {
        const root = rootRef.current;
        const a = root?.querySelector(`[data-panel="${previous}"]`)?.getBoundingClientRect();
        const b = root?.querySelector(`[data-panel="${id}"]`)?.getBoundingClientRect();
        const current = layoutRef.current;
        splitStart.current = {
          a: a ? (columnDock ? a.height : a.width) : 0,
          b: b ? (columnDock ? b.height : b.width) : 0,
          wa: current.weights[previous],
          wb: current.weights[id],
        };
      };
      const apply = (delta: number) => {
        const { a, b, wa, wb } = splitStart.current;
        if (a + b < PANEL_MIN * 2) return;
        const first = Math.min(a + b - PANEL_MIN, Math.max(PANEL_MIN, a + delta));
        const total = wa + wb;
        onLayout((l) =>
          setWeights(l, {
            [previous]: (first / (a + b)) * total,
            [id]: ((a + b - first) / (a + b)) * total,
          }),
        );
      };
      const share = layout.weights[previous] / (layout.weights[previous] + layout.weights[id]);
      return [
        <Splitter
          key={`split-${id}`}
          orientation={columnDock ? "horizontal" : "vertical"}
          label={`Resize ${PANEL_TITLES[previous]} and ${PANEL_TITLES[id]}`}
          value={share * 100}
          min={0}
          max={100}
          edge={`${previous}|${id}`}
          onDragStart={measure}
          onDrag={apply}
          onNudge={(delta) => {
            measure();
            apply(delta);
          }}
          onReset={() => onLayout((l) => setWeights(l, { [previous]: 1, [id]: 1 }))}
        />,
        frame,
      ];
    });

    const dock = (
      <div
        key={`dock-${side}`}
        data-dock={side}
        style={
          columnDock
            ? { flex: `0 1 ${size}px`, minWidth: limits.min }
            : { flex: `0 1 ${size}px`, minHeight: limits.min }
        }
        className={cx(
          "flex min-h-0 min-w-0 border-card-border",
          columnDock ? "flex-col" : "flex-row",
          EDGE_BORDER[side],
        )}
      >
        {panelsInDock}
      </div>
    );
    const edge = (
      <Splitter
        key={`edge-${side}`}
        orientation={columnDock ? "vertical" : "horizontal"}
        label={`Resize the ${SIDE_LABEL[side].toLowerCase()} panels`}
        value={size}
        min={limits.min}
        max={roomFor(layout)}
        edge={side}
        onDragStart={() => {
          dockStart.current = {
            size: layoutRef.current.docks[side].size,
            max: roomFor(layoutRef.current),
          };
        }}
        onDrag={(delta) => {
          const { size: from, max } = dockStart.current;
          const next = Math.min(from + delta * GROW[side], Math.max(limits.min, max));
          onLayout((l) => setDockSize(l, side, next));
        }}
        onNudge={(delta) => {
          const next = Math.min(
            size + delta * GROW[side],
            Math.max(limits.min, roomFor(layoutRef.current)),
          );
          onLayout((l) => setDockSize(l, side, next));
        }}
        onReset={() => onLayout((l) => setDockSize(l, side, limits.initial))}
      />
    );
    // The line sits between the dock and the Files area.
    return side === "left" || side === "top" ? [dock, edge] : [edge, dock];
  };

  return (
    <div ref={rootRef} className="relative flex min-h-0 flex-1 overflow-hidden">
      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
      {renderDock("left")}
      <div ref={centerRef} className="flex min-h-0 min-w-[96px] flex-1 flex-col">
        {renderDock("top")}
        <main
          aria-label="Files"
          className="flex min-h-[96px] min-w-0 flex-1 flex-col overflow-hidden"
        >
          {children}
        </main>
        {renderDock("bottom")}
      </div>
      {renderDock("right")}

      {drag && (
        <>
          {/* Catches the pointer so nothing underneath reacts while a panel is carried. */}
          <div aria-hidden="true" className="fixed inset-0 z-40 cursor-grabbing" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[41]">
            {DOCK_SIDES.map((side) => (
              <div
                key={side}
                data-drop-zone={side}
                data-active={drag.target === side}
                style={drag.zones[side]}
                className={cx(
                  "absolute rounded-md border-2 border-dashed transition-colors",
                  drag.target === side
                    ? "border-ring bg-primary/30"
                    : "border-ring/40 bg-primary/[0.06]",
                )}
              />
            ))}
          </div>
          <div
            aria-hidden="true"
            style={{ left: drag.x + 14, top: drag.y + 14 }}
            className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-button border border-popover-border bg-popover px-2.5 py-1.5 text-xs font-semibold text-popover-foreground shadow-xl shadow-black/50"
          >
            {panels[drag.id].icon}
            {PANEL_TITLES[drag.id]}
            <span className="font-normal text-muted-foreground">
              {drag.target ? `→ ${SIDE_LABEL[drag.target]}` : "Drop on an edge"}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
