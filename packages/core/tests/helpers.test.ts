import assert from "node:assert/strict";
import {
  baseName,
  compareEntries,
  formatBytes,
  isCanonicalRelPath,
  isHiddenName,
  isJunkName,
  isSafeSegment,
  joinRelPath,
  kindForName,
  normalizeRelPath,
  pageWindow,
  parentRelPath,
  relPathSegments,
  splitExt,
  usedPercent,
  type SortableEntry,
} from "../src";
import { test } from "./_harness";

test("path normalisation accepts both separators", () => {
  assert.equal(
    normalizeRelPath("Harbor Lights\\02_Dailies\\Day 03"),
    "Harbor Lights/02_Dailies/Day 03",
  );
  assert.equal(
    normalizeRelPath("Harbor Lights/02_Dailies/Day 03"),
    "Harbor Lights/02_Dailies/Day 03",
  );
  assert.equal(normalizeRelPath("\\a//b\\./c/"), "a/b/c");
  assert.equal(normalizeRelPath(""), "");
  assert.equal(normalizeRelPath("/"), "");
});

test("paths that climb out of the volume are refused", () => {
  assert.equal(normalizeRelPath("a/../../etc"), null);
  assert.equal(normalizeRelPath("..\\Windows"), null);
  assert.equal(normalizeRelPath("a/b\0c"), null);
  // ".." inside a name is fine; only a whole ".." segment climbs.
  assert.equal(normalizeRelPath("a/take..2.mov"), "a/take..2.mov");
});

test("canonical form", () => {
  assert.equal(isCanonicalRelPath(""), true);
  assert.equal(isCanonicalRelPath("a/b.mov"), true);
  assert.equal(isCanonicalRelPath("a\\b.mov"), false);
  assert.equal(isCanonicalRelPath("/a"), false);
  assert.equal(isCanonicalRelPath("a/"), false);
  assert.equal(isCanonicalRelPath("a/../b"), false);
  assert.equal(isSafeSegment("clip.mov"), true);
  assert.equal(isSafeSegment("a\\b"), false);
  assert.equal(isSafeSegment(".."), false);
});

test("joining, parents, segments", () => {
  assert.equal(joinRelPath("", "Day 03"), "Day 03");
  assert.equal(joinRelPath("a/b", "c.mov"), "a/b/c.mov");
  assert.equal(parentRelPath("a/b/c.mov"), "a/b");
  assert.equal(parentRelPath("a"), "");
  assert.equal(parentRelPath(""), "");
  assert.deepEqual(relPathSegments("a/b/c"), ["a", "b", "c"]);
  assert.deepEqual(relPathSegments(""), []);
  assert.equal(baseName("a/b/c.mov"), "c.mov");
});

test("stem and extension", () => {
  assert.deepEqual(splitExt("HL_Mix_5.1_v3.wav"), { stem: "HL_Mix_5.1_v3", ext: ".wav" });
  assert.deepEqual(splitExt("clip.MOV"), { stem: "clip", ext: ".MOV" });
  assert.deepEqual(splitExt(".gitignore"), { stem: ".gitignore", ext: "" });
  assert.deepEqual(splitExt("README"), { stem: "README", ext: "" });
  assert.deepEqual(splitExt("notes.final draft"), { stem: "notes.final draft", ext: "" });
});

test("kind detection from the extension", () => {
  assert.equal(kindForName("A003_C012.MOV", false), "video");
  assert.equal(kindForName("B002.mxf", false), "video");
  assert.equal(kindForName("frame_0001.dpx", false), "video");
  assert.equal(kindForName("HL_Mix_5.1_v3.wav", false), "audio");
  assert.equal(kindForName("poster.tif", false), "image");
  assert.equal(kindForName("frame.exr", false), "image");
  assert.equal(kindForName("HL_EN_SDH.srt", false), "caption");
  assert.equal(kindForName("report.pdf", false), "document");
  assert.equal(kindForName("mystery.xyz", false), "other");
  assert.equal(kindForName("README", false), "other");
  assert.equal(kindForName(".mov", false), "other");
  assert.equal(kindForName("Day 03.mov", true), "folder");
});

test("junk filter", () => {
  for (const junk of [
    ".DS_Store",
    "Thumbs.db",
    "THUMBS.DB",
    "._A003_C012.mov",
    "desktop.ini",
    "$RECYCLE.BIN",
    "System Volume Information",
    ".Spotlight-V100",
    ".Trashes",
  ]) {
    assert.equal(isJunkName(junk), true, junk);
  }
  for (const keep of [
    "A003_C012.mov",
    ".gitignore",
    "Thumbs.db.mov",
    "$100_budget.xlsx",
    "_notes.txt",
  ]) {
    assert.equal(isJunkName(keep), false, keep);
  }
  assert.equal(isHiddenName(".gitignore"), true);
  assert.equal(isHiddenName("clip.mov"), false);
});

test("file sizes: one decimal under ten, none from ten up", () => {
  const KB = 1024;
  const MB = KB * 1024;
  const GB = MB * 1024;
  const TB = GB * 1024;
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(KB), "1.0 KB");
  assert.equal(formatBytes(24 * KB), "24 KB");
  assert.equal(formatBytes(247 * MB), "247 MB");
  assert.equal(formatBytes(8.6 * GB), "8.6 GB");
  assert.equal(formatBytes(9.96 * GB), "10 GB");
  assert.equal(formatBytes(18.4 * GB), "18 GB");
  assert.equal(formatBytes(412 * GB), "412 GB");
  assert.equal(formatBytes(1023.9 * MB), "1.0 GB");
  assert.equal(formatBytes(3.1 * TB), "3.1 TB");
  assert.equal(formatBytes(5000 * TB), "5000 TB");
  assert.equal(formatBytes(-1), "—");
});

test("volume usage", () => {
  assert.equal(usedPercent(1000, 250), 75);
  assert.equal(usedPercent(null, 250), null);
  assert.equal(usedPercent(0, 0), null);
  assert.equal(usedPercent(100, 400), 0);
});

const e = (
  name: string,
  kind: SortableEntry["kind"],
  size: number | null,
  mtime: string,
): SortableEntry => ({
  name,
  kind,
  size,
  mtime,
});

test("sorting keeps folders first and orders names naturally", () => {
  const list = [
    e("clip10.mov", "video", 30, "2026-11-03"),
    e("Zed", "folder", null, "2026-11-01"),
    e("clip2.mov", "video", 10, "2026-11-02"),
    e("alpha", "folder", null, "2026-11-05"),
    e("Clip1.mov", "video", 20, "2026-11-04"),
  ];
  const names = (key: "name" | "size" | "mtime", dir: "asc" | "desc") =>
    [...list].sort(compareEntries({ key, dir })).map((x) => x.name);
  assert.deepEqual(names("name", "asc"), ["alpha", "Zed", "Clip1.mov", "clip2.mov", "clip10.mov"]);
  assert.deepEqual(names("name", "desc"), ["Zed", "alpha", "clip10.mov", "clip2.mov", "Clip1.mov"]);
  assert.deepEqual(names("size", "desc"), ["alpha", "Zed", "clip10.mov", "Clip1.mov", "clip2.mov"]);
  assert.deepEqual(names("mtime", "asc"), ["Zed", "alpha", "clip2.mov", "clip10.mov", "Clip1.mov"]);
});

test("paging", () => {
  assert.deepEqual(pageWindow(1200, null, 500), { start: 0, end: 500, nextCursor: "500" });
  assert.deepEqual(pageWindow(1200, "500", 500), { start: 500, end: 1000, nextCursor: "1000" });
  assert.deepEqual(pageWindow(1200, "1000", 500), { start: 1000, end: 1200, nextCursor: null });
  assert.deepEqual(pageWindow(3, "junk", 500), { start: 0, end: 3, nextCursor: null });
  assert.deepEqual(pageWindow(3, "99", 500), { start: 3, end: 3, nextCursor: null });
  assert.deepEqual(pageWindow(0, null, 500), { start: 0, end: 0, nextCursor: null });
});
