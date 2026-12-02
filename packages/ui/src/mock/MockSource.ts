import {
  BaseSource,
  SourceError,
  compareEntries,
  isHiddenName,
  joinRelPath,
  kindForName,
  pageWindow,
  relPathSegments,
  type Entry,
  type EntryRef,
  type ListOptions,
  type ListPage,
  type SearchQuery,
  type Unsubscribe,
  type Volume,
} from "@maiden-vault/core";

// Sample data for the website until CloudSource exists (Phase 5), and for UI
// work without a file system. The drives and the Day 03 folder are the ones on
// the design canvas (docs/plan/design/Main.dc.html). None of it is real.

const GB = 1024 ** 3;
const TB = 1024 ** 4;
const MB = 1024 ** 2;

interface Node {
  name: string;
  /** Bytes; leave out for a folder. */
  size?: number;
  children?: Node[];
  package?: "IMF" | "DCP";
}

const folder = (name: string, children: Node[] = []): Node => ({ name, children });
const file = (name: string, size: number): Node => ({ name, size });

const DAY_03: Node[] = [
  file("A003_C012_0412XY.mov", 18.4 * GB),
  file("A003_C013_0412KB.mov", 8.6 * GB),
  file("B002_C004_0412RT.mxf", 5.1 * GB),
  file("B002_C005_0412RT.mxf", 9.7 * GB),
  { name: "HL_Trailer_v07_IMF", size: 41 * GB, package: "IMF" },
  { name: "HL_Reel2_DCP", size: 96 * GB, package: "DCP" },
  file("HL_Mix_5.1_v3.wav", 1.3 * GB),
  file("HL_EN_SDH.srt", 24 * 1024),
  file("A004_C001_0412MN.mov", 3.2 * GB),
  file("HL_Poster_Key_v2.tif", 247 * MB),
  file("A004_C002_0412MN.mov", 6.3 * GB),
  file("HL_Spot30_H264.mp4", 84 * MB),
];

const HARBOR_LIGHTS = folder("Harbor Lights", [
  folder("01_Edit"),
  folder("02_Dailies", [folder("Day 01"), folder("Day 02"), folder("Day 03", DAY_03)]),
  folder("03_Audio", [file("HL_Mix_5.1_v3.wav", 1.3 * GB)]),
  folder("04_GFX"),
  folder("05_Deliverables"),
  folder("06_QC"),
]);

const VOLUMES: { volume: Volume; root: Node[] }[] = [
  {
    volume: {
      id: "mock-system",
      name: "Macintosh HD",
      mountPath: "/",
      kind: "internal",
      totalBytes: 2 * TB,
      freeBytes: 412 * GB,
      readOnly: false,
      ejectable: false,
    },
    root: [folder("Applications"), folder("Users", [folder("Shared")])],
  },
  {
    volume: {
      id: "mock-raid",
      name: "RAID_01",
      mountPath: "/Volumes/RAID_01",
      kind: "internal",
      totalBytes: 8 * TB,
      freeBytes: 3.1 * TB,
      readOnly: false,
      ejectable: false,
    },
    root: [HARBOR_LIGHTS, folder("Spring Promo"), folder("Dailies Inbox")],
  },
  {
    volume: {
      id: "mock-shuttle",
      name: "Shuttle_A",
      mountPath: "/Volumes/Shuttle_A",
      kind: "external",
      totalBytes: 2 * TB,
      freeBytes: 1.32 * TB,
      readOnly: false,
      ejectable: true,
    },
    root: [folder("CARD_A003"), folder("CARD_B002")],
  },
  {
    volume: {
      id: "mock-nas",
      name: "nas-edit / Media",
      mountPath: "//nas-edit/Media",
      kind: "network",
      totalBytes: null,
      freeBytes: null,
      readOnly: false,
      ejectable: false,
    },
    root: [folder("Archive"), folder("Stock")],
  },
  {
    volume: {
      id: "mock-cloud-hl",
      name: "Harbor Lights",
      mountPath: "cloud://harbor-lights",
      kind: "cloud",
      totalBytes: null,
      freeBytes: null,
      readOnly: false,
      ejectable: false,
    },
    root: [folder("Review", [file("HL_Trailer_v07.mp4", 620 * MB)])],
  },
  {
    volume: {
      id: "mock-cloud-sp",
      name: "Spring Promo",
      mountPath: "cloud://spring-promo",
      kind: "cloud",
      totalBytes: null,
      freeBytes: null,
      readOnly: false,
      ejectable: false,
    },
    root: [],
  },
];

const MODIFIED = "2026-11-26T07:30:00.000Z";

export class MockSource extends BaseSource {
  readonly id = "mock";

  listVolumes(): Promise<Volume[]> {
    return Promise.resolve(VOLUMES.map((v) => v.volume));
  }

  /** Sample drives never come or go. */
  watchVolumes(): Unsubscribe {
    return () => {};
  }

  list(dir: EntryRef, opts: ListOptions): Promise<ListPage> {
    const found = VOLUMES.find((v) => v.volume.id === dir.volumeId);
    if (!found)
      return Promise.reject(new SourceError("offline", "This drive is no longer connected"));

    let nodes = found.root;
    for (const segment of relPathSegments(dir.path)) {
      const next = nodes.find((n) => n.name === segment && n.children);
      if (!next?.children) return Promise.reject(new SourceError("notFound", "No such folder"));
      nodes = next.children;
    }

    const entries: Entry[] = nodes
      .filter((n) => opts.showHidden || !isHiddenName(n.name))
      .map((n) => {
        const kind = n.package ? "package" : kindForName(n.name, n.children !== undefined);
        return {
          ref: { sourceId: this.id, volumeId: dir.volumeId, path: joinRelPath(dir.path, n.name) },
          name: n.name,
          kind,
          size: n.size ?? null,
          mtime: MODIFIED,
          ctime: null,
          fingerprint: null,
          sequence: null,
          package: n.package ? { type: n.package, cplCount: 1, title: null } : null,
          offline: false,
        };
      })
      .filter((e) => e.kind === "folder" || opts.kinds === null || opts.kinds.includes(e.kind))
      .sort(compareEntries(opts.sort));

    const { start, end, nextCursor } = pageWindow(entries.length, opts.cursor, opts.limit);
    return Promise.resolve({
      dir,
      entries: entries.slice(start, end),
      nextCursor,
      total: entries.length,
      skipped: 0,
    });
  }

  /** Names that contain every word, in the folder and everything under it. */
  override search(q: SearchQuery): Promise<ListPage> {
    const scope = q.scope;
    if (!scope) return Promise.reject(new SourceError("invalid", "Open a folder to search in it"));
    const found = VOLUMES.find((v) => v.volume.id === scope.volumeId);
    if (!found) {
      return Promise.reject(new SourceError("offline", "This drive is no longer connected"));
    }
    let nodes = found.root;
    for (const segment of relPathSegments(scope.path)) {
      const next = nodes.find((n) => n.name === segment && n.children);
      if (!next?.children) return Promise.reject(new SourceError("notFound", "No such folder"));
      nodes = next.children;
    }

    const terms = q.text.toLowerCase().split(/\s+/).filter(Boolean);
    const entries: Entry[] = [];
    const visit = (list: Node[], base: string) => {
      for (const n of list) {
        const path = joinRelPath(base, n.name);
        const lower = n.name.toLowerCase();
        if (terms.length > 0 && terms.every((term) => lower.includes(term))) {
          entries.push({
            ref: { sourceId: this.id, volumeId: scope.volumeId, path },
            name: n.name,
            kind: n.package ? "package" : kindForName(n.name, n.children !== undefined),
            size: n.size ?? null,
            mtime: MODIFIED,
            ctime: null,
            fingerprint: null,
            sequence: null,
            package: n.package ? { type: n.package, cplCount: 1, title: null } : null,
            offline: false,
          });
        }
        if (n.children) visit(n.children, path);
      }
    };
    visit(nodes, scope.path);
    entries.sort(compareEntries({ key: "name", dir: "asc" }));
    const shown = entries.slice(0, q.limit);
    return Promise.resolve({
      dir: scope,
      entries: shown,
      nextCursor: null,
      total: shown.length,
      skipped: 0,
      truncated: entries.length > shown.length,
    });
  }
}
