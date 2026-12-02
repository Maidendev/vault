import assert from "node:assert/strict";
import { freeName, isProgramName, zipNameFor } from "../src";
import { test } from "./_harness";

test("a taken name gets _2, _3… before the extension", () => {
  const taken = new Set(["clip.mov", "clip_2.mov", "notes", "notes_2"]);
  const isTaken = (n: string) => taken.has(n);
  assert.equal(freeName("fresh.mov", isTaken), "fresh.mov");
  assert.equal(freeName("clip.mov", isTaken), "clip_3.mov");
  assert.equal(freeName("notes", isTaken), "notes_3");
  assert.equal(
    freeName(".hidden", (n) => n === ".hidden"),
    ".hidden_2",
  );
  assert.throws(() => freeName("x.mov", () => true));
});

test("the zip is named after what is in it", () => {
  assert.equal(
    zipNameFor([{ name: "Flatliners – 1990.mp4", isFolder: false }], "DEMO"),
    "Flatliners – 1990.zip",
  );
  assert.equal(zipNameFor([{ name: "Day 03", isFolder: true }], "DEMO"), "Day 03.zip");
  assert.equal(zipNameFor([{ name: "Day 1.2", isFolder: true }], "DEMO"), "Day 1.2.zip");
  const two = [
    { name: "a.mov", isFolder: false },
    { name: "b.mov", isFolder: false },
  ];
  assert.equal(zipNameFor(two, "DEMO_FOOTAGE"), "DEMO_FOOTAGE.zip");
  assert.equal(zipNameFor(two, ""), "Archive.zip");
});

test("programs and scripts are never launched", () => {
  for (const name of [
    "setup.exe",
    "SETUP.EXE",
    "run.bat",
    "x.cmd",
    "a.ps1",
    "a.vbs",
    "a.js",
    "a.msi",
    "link.lnk",
    "Safari.app",
    "run.sh",
    "tool.command",
    "disk.dmg",
    "evil.exe.",
    "evil.exe ",
    "a.scr",
    "a.jar",
    "a.hta",
  ]) {
    assert.equal(isProgramName(name), true, name);
  }
  for (const name of [
    "clip.mov",
    "photo.jpg",
    "notes.txt",
    "exe",
    ".exe",
    "a.exe.mov",
    "script.json",
    "Clip.MP4",
  ]) {
    assert.equal(isProgramName(name), false, name);
  }
});
