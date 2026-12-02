import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { archiveCommand } from "../src/main/ops/compress";
import {
  isInterpreter,
  launchCommand,
  listApps,
  parseMacHandlers,
  parseWindowsHandlers,
  windowsChooser,
} from "../src/main/ops/openwith";

// ---- What the Windows script prints becomes a tidy list ----
const windowsOutput = JSON.stringify([
  { path: "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe", name: "VLC media player" },
  { path: "c:\\program files\\videolan\\vlc\\VLC.EXE", name: "VLC again" },
  { path: "C:\\Windows\\System32\\cmd.exe", name: "Windows Command Processor" },
  { path: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", name: "PowerShell" },
  { path: "relative\\thing.exe", name: "Not absolute" },
  { path: "C:\\Apps\\Adobe\\Premiere Pro.exe", name: "Adobe Premiere Pro" },
  { path: "D:\\Tools\\a.exe", name: "Alpha" },
]);
assert.deepEqual(
  parseWindowsHandlers(windowsOutput).map((a) => a.name),
  ["Adobe Premiere Pro", "Alpha", "VLC media player"],
  "sorted by name; duplicates, interpreters and relative paths dropped",
);
// A long registered description is cut down to something a menu can show.
assert.deepEqual(
  parseWindowsHandlers(
    JSON.stringify([
      {
        path: "C:\\Program Files\\MaidenPlayer\\MaidenPlayer.exe",
        name: "MaidenPlayer — A professional cross-platform video player with instant streaming playback",
      },
      {
        path: "C:\\Tools\\Odd.exe",
        name: "An extremely long description with no dash anywhere in it at all",
      },
    ]),
  ).map((a) => a.name),
  ["MaidenPlayer", "Odd"],
);
assert.deepEqual(parseWindowsHandlers(""), []);
assert.deepEqual(parseWindowsHandlers("not json"), []);
assert.deepEqual(parseWindowsHandlers('{"path":1}'), []);

// ---- macOS ----
assert.deepEqual(
  parseMacHandlers(
    JSON.stringify([
      "/Applications/VLC.app",
      "/System/Applications/QuickTime Player.app",
      "/bin/sh",
      "relative.app",
    ]),
  ),
  [
    { path: "/System/Applications/QuickTime Player.app", name: "QuickTime Player" },
    { path: "/Applications/VLC.app", name: "VLC" },
  ],
);
assert.deepEqual(parseMacHandlers("garbage"), []);

assert.equal(isInterpreter("C:\\Windows\\System32\\cmd.exe", "win32"), true);
assert.equal(isInterpreter("C:\\Tools\\vlc.exe", "win32"), false);
assert.equal(isInterpreter("/usr/bin/osascript", "darwin"), true);

// ---- Launching: the file is the program's only argument, no shell ----
assert.deepEqual(launchCommand("win32", "C:\\Tools\\vlc.exe", "F:\\A B\\clip.mp4"), {
  file: "C:\\Tools\\vlc.exe",
  args: ["F:\\A B\\clip.mp4"],
});
assert.deepEqual(launchCommand("darwin", "/Applications/VLC.app", "/Volumes/X/clip.mp4"), {
  file: "/usr/bin/open",
  args: ["-a", "/Applications/VLC.app", "/Volumes/X/clip.mp4"],
});
assert.deepEqual(windowsChooser("F:\\clip.mp4").args, [
  "shell32.dll,OpenAs_RunDLL",
  "F:\\clip.mp4",
]);

// ---- The zip command ----
const win = archiveCommand("win32", "F:\\M\\.vault-1.zip", "F:\\M", ["clip.mov", "-weird name"]);
assert.ok(win.file.toLowerCase().endsWith("tar.exe"));
assert.deepEqual(win.args, [
  "-a",
  "-c",
  "-f",
  "F:\\M\\.vault-1.zip",
  "-C",
  "F:\\M",
  "clip.mov",
  "./-weird name",
]);
assert.equal(win.cwd, "F:\\M");
const one = archiveCommand("darwin", "/V/.vault-1.zip", "/V", ["Day 03"]);
assert.deepEqual(one, {
  file: "/usr/bin/ditto",
  args: ["-c", "-k", "--keepParent", "/V/Day 03", "/V/.vault-1.zip"],
  cwd: "/V",
});
const many = archiveCommand("darwin", "/V/.vault-1.zip", "/V", ["a.mov", "b.mov"]);
assert.equal(many.file, "/usr/bin/zip");
assert.deepEqual(many.args, ["-r", "-q", "/V/.vault-1.zip", "a.mov", "b.mov"]);

// ---- For real, on Windows: ask the registry about a file type ----
if (process.platform === "win32") {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vault-openwith-"));
  try {
    const sample = path.join(dir, "clip.mp4");
    await fs.writeFile(sample, "x");
    const apps = await listApps(sample, "win32");
    console.log(
      `  (this PC offers ${apps.length} apps for .mp4: ${apps.map((a) => a.name).join(", ")})`,
    );
    assert.ok(Array.isArray(apps));
    for (const app of apps) {
      assert.ok(path.win32.isAbsolute(app.path));
      await fs.access(app.path); // every listed program really exists
      assert.equal(isInterpreter(app.path, "win32"), false);
    }
    // No extension: nothing to ask about.
    assert.deepEqual(await listApps(path.join(dir, "README"), "win32"), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
