import type { EntryKind } from "./schemas/entry";
import type { ListSort } from "./schemas/listing";

// Ordering and paging shared by every Source, so a folder reads the same on
// desktop, web and phone.

export interface SortableEntry {
  name: string;
  kind: EntryKind;
  size: number | null;
  mtime: string;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Natural, case-insensitive name order: clip2 before clip10. */
export function compareNames(a: string, b: string): number {
  return collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Folders always come first; ties fall back to the name. */
export function compareEntries(sort: ListSort): (a: SortableEntry, b: SortableEntry) => number {
  const flip = sort.dir === "desc" ? -1 : 1;
  return (a, b) => {
    const aFolder = a.kind === "folder";
    const bFolder = b.kind === "folder";
    if (aFolder !== bFolder) return aFolder ? -1 : 1;
    let order: number;
    if (sort.key === "size") order = (a.size ?? -1) - (b.size ?? -1);
    else if (sort.key === "mtime") order = a.mtime < b.mtime ? -1 : a.mtime > b.mtime ? 1 : 0;
    else if (sort.key === "kind") order = a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
    else order = compareNames(a.name, b.name);
    if (order !== 0) return order * flip;
    return compareNames(a.name, b.name);
  };
}

/** Which slice of `total` items a cursor and limit ask for. Cursors are opaque to callers. */
export function pageWindow(
  total: number,
  cursor: string | null,
  limit: number,
): { start: number; end: number; nextCursor: string | null } {
  const offset = cursor !== null && /^\d{1,15}$/.test(cursor) ? parseInt(cursor, 10) : 0;
  const start = Math.min(offset, total);
  const end = Math.min(start + limit, total);
  return { start, end, nextCursor: end < total ? String(end) : null };
}
