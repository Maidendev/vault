import assert from "node:assert/strict";
import type { Volume } from "@maiden-vault/core";
import { locateAbsolutePath } from "../src/main/fs/locate";

const volume = (id: string, mountPath: string, kind: Volume["kind"] = "internal"): Volume => ({
  id,
  name: id,
  mountPath,
  kind,
  totalBytes: null,
  freeBytes: null,
  readOnly: false,
  ejectable: false,
});

const windows = [
  volume("win-C", "C:\\"),
  volume("win-F", "F:\\"),
  volume("win-nas", "\\\\nas\\Media", "network"),
];

// A folder picked in the Open dialog becomes a drive and a path inside it.
assert.deepEqual(locateAbsolutePath(windows, "F:\\Sean.hartlm Dropbox\\Sean", "win32"), {
  volumeId: "win-F",
  path: "Sean.hartlm Dropbox/Sean",
});
assert.deepEqual(locateAbsolutePath(windows, "F:\\", "win32"), { volumeId: "win-F", path: "" });
assert.deepEqual(locateAbsolutePath(windows, "f:\\sean\\x", "win32"), {
  volumeId: "win-F",
  path: "sean/x",
});
assert.deepEqual(locateAbsolutePath(windows, "\\\\nas\\Media\\Archive", "win32"), {
  volumeId: "win-nas",
  path: "Archive",
});
assert.equal(locateAbsolutePath(windows, "Z:\\nowhere", "win32"), null);
assert.equal(locateAbsolutePath([], "C:\\", "win32"), null);

// A drive mounted inside another wins over the one around it.
const mac = [
  volume("mac-root", "/"),
  volume("mac-raid", "/Volumes/RAID_01", "external"),
  volume("mac-cloud", "/Volumes/RAID_01/Cloud", "cloud"),
];
assert.deepEqual(locateAbsolutePath(mac, "/Volumes/RAID_01/Projects/Dailies", "darwin"), {
  volumeId: "mac-raid",
  path: "Projects/Dailies",
});
assert.deepEqual(locateAbsolutePath(mac, "/Users/me", "darwin"), {
  volumeId: "mac-root",
  path: "Users/me",
});
// Cloud rows never answer for a path on disk.
assert.deepEqual(locateAbsolutePath(mac, "/Volumes/RAID_01/Cloud/x", "darwin"), {
  volumeId: "mac-raid",
  path: "Cloud/x",
});
