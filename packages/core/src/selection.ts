// Which items are selected in the Files area. Pure, so the rules (click,
// Ctrl-click, Shift-click, select all) are tested and every screen behaves alike.
//
// Items are named by their path, and `order` is the paths in the order they are
// shown. The result always lists the selected paths in that order, so the first
// one is the top-left item and "the selection" reads the same wherever it's used.

export interface Selection {
  /** The selected paths, in display order. */
  paths: readonly string[];
  /** Where a Shift-click range starts: the last item clicked without Shift. */
  anchor: string | null;
  /** The item the keyboard moves from: the last item clicked or arrived at. */
  focus: string | null;
}

export interface SelectModifiers {
  /** Ctrl on Windows and Linux, Cmd on a Mac. */
  toggle: boolean;
  /** Shift: extend from the anchor. */
  range: boolean;
}

export const EMPTY_SELECTION: Selection = { paths: [], anchor: null, focus: null };

function inOrder(order: readonly string[], chosen: ReadonlySet<string>): string[] {
  return order.filter((path) => chosen.has(path));
}

/** The selection after the person clicks (or arrows onto) `target`. */
export function selectItem(
  current: Selection,
  order: readonly string[],
  target: string,
  mods: SelectModifiers,
): Selection {
  const targetIndex = order.indexOf(target);
  if (targetIndex < 0) return current;

  if (mods.range) {
    const anchorIndex = current.anchor === null ? -1 : order.indexOf(current.anchor);
    // With no anchor to extend from, a Shift-click selects just that item.
    const from = anchorIndex < 0 ? targetIndex : anchorIndex;
    const low = Math.min(from, targetIndex);
    const high = Math.max(from, targetIndex);
    const chosen = new Set(order.slice(low, high + 1));
    if (mods.toggle) for (const path of current.paths) chosen.add(path);
    return {
      paths: inOrder(order, chosen),
      anchor: anchorIndex < 0 ? target : current.anchor,
      focus: target,
    };
  }

  if (mods.toggle) {
    const chosen = new Set(current.paths);
    if (chosen.has(target)) chosen.delete(target);
    else chosen.add(target);
    return { paths: inOrder(order, chosen), anchor: target, focus: target };
  }

  return { paths: [target], anchor: target, focus: target };
}

/** Everything selected (Ctrl+A). The focus stays where it was, or goes to the first item. */
export function selectAll(current: Selection, order: readonly string[]): Selection {
  if (order.length === 0) return current;
  const focus = current.focus !== null && order.includes(current.focus) ? current.focus : order[0];
  return { paths: [...order], anchor: order[0] ?? null, focus: focus ?? null };
}

/** The selection with items that are no longer shown (a folder was read again) dropped. */
export function pruneSelection(current: Selection, order: readonly string[]): Selection {
  const present = new Set(order);
  const paths = current.paths.filter((path) => present.has(path));
  const anchor = current.anchor !== null && present.has(current.anchor) ? current.anchor : null;
  const focus = current.focus !== null && present.has(current.focus) ? current.focus : null;
  if (
    paths.length === current.paths.length &&
    anchor === current.anchor &&
    focus === current.focus
  ) {
    return current;
  }
  return { paths, anchor, focus };
}
