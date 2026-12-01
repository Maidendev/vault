import type { EntryKind } from "./schemas/entry";

// What kind of thing a name is, from its extension. The media rows are
// Maiden's KIND_BY_EXT (shared/projects-schema.ts) so both apps agree; Vault
// adds documents. Sniffing file contents, image sequences and IMF/DCP
// packages come later in Phase 1.

const KIND_BY_EXT: Readonly<Record<string, EntryKind>> = {
  mp4: "video",
  mov: "video",
  avi: "video",
  mkv: "video",
  mxf: "video",
  m4v: "video",
  webm: "video",
  flv: "video",
  wmv: "video",
  mpg: "video",
  mpeg: "video",
  ts: "video",
  mts: "video",
  m2ts: "video",
  dpx: "video",
  mp3: "audio",
  wav: "audio",
  aac: "audio",
  flac: "audio",
  ogg: "audio",
  m4a: "audio",
  opus: "audio",
  aif: "audio",
  aiff: "audio",
  png: "image",
  jpg: "image",
  jpeg: "image",
  tif: "image",
  tiff: "image",
  exr: "image",
  webp: "image",
  bmp: "image",
  gif: "image",
  srt: "caption",
  vtt: "caption",
  scc: "caption",
  ttml: "caption",
  dfxp: "caption",
  ass: "caption",
  stl: "caption",
  pdf: "document",
  txt: "document",
  md: "document",
  rtf: "document",
  doc: "document",
  docx: "document",
  xls: "document",
  xlsx: "document",
  csv: "document",
  ppt: "document",
  pptx: "document",
  xml: "document",
  json: "document",
  edl: "document",
  aaf: "document",
  fcpxml: "document",
};

export function kindForName(name: string, isFolder: boolean): EntryKind {
  if (isFolder) return "folder";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "other";
  return KIND_BY_EXT[name.slice(dot + 1).toLowerCase()] ?? "other";
}

// Files the operating systems scatter around that nobody wants to see.
const JUNK_NAMES = new Set(
  [
    // macOS
    ".DS_Store",
    ".Spotlight-V100",
    ".Trashes",
    ".fseventsd",
    ".TemporaryItems",
    ".DocumentRevisions-V100",
    ".apdisk",
    ".VolumeIcon.icns",
    // Windows
    "Thumbs.db",
    "ehthumbs.db",
    "desktop.ini",
    "$RECYCLE.BIN",
    "System Volume Information",
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "DumpStack.log",
    "DumpStack.log.tmp",
    "$WinREAgent",
    "$SysReset",
    "$WINDOWS.~BT",
    "$Windows.~WS",
    "$GetCurrent",
    "Config.Msi",
  ].map((n) => n.toLowerCase()),
);

/** OS junk: never listed, whatever the "show hidden" setting says. */
export function isJunkName(name: string): boolean {
  // "._clip.mov" is a macOS resource fork left on non-Mac file systems.
  return name.startsWith("._") || JUNK_NAMES.has(name.toLowerCase());
}

/** Dotfiles: hidden unless the user asks to see them. */
export function isHiddenName(name: string): boolean {
  return name.startsWith(".");
}
