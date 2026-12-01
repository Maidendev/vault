import { SourceError, type EntryKind } from "@maiden-vault/core";

/** Joins class names, skipping anything falsy. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const KIND_LABELS: Readonly<Record<EntryKind, string>> = {
  folder: "Folder",
  video: "Video",
  audio: "Audio",
  image: "Image",
  sequence: "Image sequence",
  caption: "Captions",
  package: "Package",
  document: "Document",
  other: "File",
};

/** An exact count with thousands separators: 20,412. */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

export function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** What to tell a person when a Source call fails. */
export function describeError(error: unknown): string {
  if (error instanceof SourceError) {
    if (error.code === "denied") return "You don't have permission to open this folder.";
    if (error.code === "notFound") return "This folder isn't there any more.";
    if (error.code === "offline") return "This drive is no longer connected.";
    return error.message;
  }
  return "Something went wrong reading this location.";
}
