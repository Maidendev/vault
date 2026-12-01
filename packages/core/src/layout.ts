import { z } from "zod";

// The arrangement of the app's panels: which edge each one is docked to, how
// big each dock is, which panels are hidden and how a dock shares its space.
// Pure data and pure functions so the rules are testable; the UI draws it
// (packages/ui/src/shell/Workspace.tsx) and remembers it between sessions.
//
// The Files area is always in the middle. Panels dock to its left, right, top
// or bottom. Left and right docks run the full height of the window; top and
// bottom docks sit above and below the Files area only.

export const PANEL_IDS = ["locations", "preview", "details"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const DOCK_SIDES = ["left", "right", "top", "bottom"] as const;
export type DockSide = (typeof DOCK_SIDES)[number];

export const PANEL_TITLES: Readonly<Record<PanelId, string>> = {
  locations: "Locations",
  preview: "Preview",
  details: "Details",
};

/** Dock thickness in pixels: the width of a left or right dock, the height of a top or bottom one. */
export const DOCK_SIZE: Readonly<Record<DockSide, { min: number; initial: number }>> = {
  left: { min: 120, initial: 232 },
  right: { min: 120, initial: 340 },
  top: { min: 90, initial: 240 },
  bottom: { min: 90, initial: 300 },
};
export const MAX_DOCK_SIZE = 4000;

const MIN_WEIGHT = 0.1;
const MAX_WEIGHT = 20;

const panelIdSchema = z.enum(PANEL_IDS);
const dockSchema = z.object({
  /** In order, top to bottom or left to right. */
  panels: z.array(panelIdSchema).max(PANEL_IDS.length),
  size: z.number().finite(),
});

/** What is kept on disk. Parsed on the way back in, because a person can edit it. */
export const layoutSchema = z.object({
  version: z.literal(1),
  docks: z.object({
    left: dockSchema,
    right: dockSchema,
    top: dockSchema,
    bottom: dockSchema,
  }),
  /** Hidden panels keep their place in a dock so showing them again puts them back. */
  hidden: z.array(panelIdSchema).max(PANEL_IDS.length),
  /** Each panel's share of its dock when the dock holds more than one. */
  weights: z.object({
    locations: z.number().finite(),
    preview: z.number().finite(),
    details: z.number().finite(),
  }),
});
export type Layout = z.infer<typeof layoutSchema>;

export function defaultLayout(): Layout {
  return {
    version: 1,
    docks: {
      left: { panels: ["locations"], size: DOCK_SIZE.left.initial },
      right: { panels: ["preview", "details"], size: DOCK_SIZE.right.initial },
      top: { panels: [], size: DOCK_SIZE.top.initial },
      bottom: { panels: [], size: DOCK_SIZE.bottom.initial },
    },
    hidden: [],
    weights: { locations: 1, preview: 1.4, details: 1 },
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampDockSize(side: DockSide, size: number): number {
  return Math.round(clamp(size, DOCK_SIZE[side].min, MAX_DOCK_SIZE));
}

type Docks = Layout["docks"];

function mapDocks(docks: Docks, fn: (dock: Docks[DockSide], side: DockSide) => Docks[DockSide]) {
  return {
    left: fn(docks.left, "left"),
    right: fn(docks.right, "right"),
    top: fn(docks.top, "top"),
    bottom: fn(docks.bottom, "bottom"),
  };
}

/**
 * A layout read from storage, repaired or replaced: anything that isn't a
 * well-formed arrangement with every panel in exactly one dock gives the
 * default layout back. Sizes and shares are brought into range.
 */
export function parseLayout(raw: unknown): Layout {
  const parsed = layoutSchema.safeParse(raw);
  if (!parsed.success) return defaultLayout();
  const layout = parsed.data;

  const placed = DOCK_SIDES.flatMap((side) => layout.docks[side].panels);
  const everyPanelOnce =
    placed.length === PANEL_IDS.length &&
    PANEL_IDS.every((id) => placed.filter((p) => p === id).length === 1);
  if (!everyPanelOnce) return defaultLayout();

  const weight = (value: number) => clamp(value, MIN_WEIGHT, MAX_WEIGHT);
  return {
    version: 1,
    docks: mapDocks(layout.docks, (dock, side) => ({
      panels: [...dock.panels],
      size: clampDockSize(side, dock.size),
    })),
    hidden: PANEL_IDS.filter((id) => layout.hidden.includes(id)),
    weights: {
      locations: weight(layout.weights.locations),
      preview: weight(layout.weights.preview),
      details: weight(layout.weights.details),
    },
  };
}

/** The dock a panel lives in (shown or hidden). */
export function dockOf(layout: Layout, id: PanelId): DockSide {
  return DOCK_SIDES.find((side) => layout.docks[side].panels.includes(id)) ?? "right";
}

export function isHidden(layout: Layout, id: PanelId): boolean {
  return layout.hidden.includes(id);
}

/** The panels on show in a dock, in order. A dock with none takes no room. */
export function visiblePanels(layout: Layout, side: DockSide): PanelId[] {
  return layout.docks[side].panels.filter((id) => !layout.hidden.includes(id));
}

/**
 * Dock a panel to an edge, after the panels already there, and show it.
 * Dropping a panel on the edge it's already on moves it to the end. Moving
 * into a dock that holds other panels shares its space equally.
 */
export function movePanel(layout: Layout, id: PanelId, side: DockSide): Layout {
  const from = dockOf(layout, id);
  const docks = mapDocks(layout.docks, (dock) => ({
    ...dock,
    panels: dock.panels.filter((p) => p !== id),
  }));
  docks[side] = { ...docks[side], panels: [...docks[side].panels, id] };

  const weights = { ...layout.weights };
  if (from !== side) for (const p of docks[side].panels) weights[p] = 1;

  return { ...layout, docks, hidden: layout.hidden.filter((h) => h !== id), weights };
}

export function setPanelHidden(layout: Layout, id: PanelId, hidden: boolean): Layout {
  const rest = layout.hidden.filter((h) => h !== id);
  return {
    ...layout,
    hidden: hidden ? PANEL_IDS.filter((p) => p === id || rest.includes(p)) : rest,
  };
}

export function togglePanel(layout: Layout, id: PanelId): Layout {
  return setPanelHidden(layout, id, !isHidden(layout, id));
}

export function setDockSize(layout: Layout, side: DockSide, size: number): Layout {
  return {
    ...layout,
    docks: { ...layout.docks, [side]: { ...layout.docks[side], size: clampDockSize(side, size) } },
  };
}

/** Change the shares of panels in a dock (dragging the line between two stacked panels). */
export function setWeights(layout: Layout, update: Partial<Record<PanelId, number>>): Layout {
  const weights = { ...layout.weights };
  for (const id of PANEL_IDS) {
    const value = update[id];
    if (value !== undefined && Number.isFinite(value)) {
      weights[id] = clamp(value, MIN_WEIGHT, MAX_WEIGHT);
    }
  }
  return { ...layout, weights };
}
