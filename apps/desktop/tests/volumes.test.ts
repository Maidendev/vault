import { volumeSchema, type Volume } from "@maiden-vault/core";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  parsePowerShellJson,
  siBlockDeviceSchema,
  siFsSizeSchema,
  volumesFromSysInfo,
  volumesFromWin32,
  win32LogicalDiskSchema,
} from "../src/main/volumes/parse";
import { VolumeService, type VolumeProvider } from "../src/main/volumes/service";

// Fixtures are made up, in the shape Windows and systeminformation report.

const WIN_JSON = JSON.stringify([
  {
    DeviceID: "C:",
    DriveType: 3,
    VolumeName: "",
    VolumeSerialNumber: "11AA22BB",
    Size: 999108374528,
    FreeSpace: 223941705728,
    ProviderName: null,
    FileSystem: "NTFS",
    Access: 0,
  },
  {
    DeviceID: "D:",
    DriveType: 3,
    VolumeName: "RAID_01",
    VolumeSerialNumber: "33CC44DD",
    Size: 4000768323584,
    FreeSpace: 1775789916160,
    ProviderName: null,
    FileSystem: "NTFS",
    Access: 0,
  },
  {
    DeviceID: "E:",
    DriveType: 3,
    VolumeName: "Shuttle_A",
    VolumeSerialNumber: "55EE66FF",
    Size: 4000733724672,
    FreeSpace: 163705782272,
    ProviderName: null,
    FileSystem: "exFAT",
    Access: 0,
  },
  {
    DeviceID: "G:",
    DriveType: 2,
    VolumeName: "CARD_A003",
    VolumeSerialNumber: "77AA88BB",
    Size: 127999737856,
    FreeSpace: 64000000000,
    ProviderName: null,
    FileSystem: "exFAT",
    Access: 0,
  },
  {
    DeviceID: "H:",
    DriveType: 2,
    VolumeName: null,
    VolumeSerialNumber: null,
    Size: null,
    FreeSpace: null,
    ProviderName: null,
    FileSystem: null,
    Access: null,
  },
  {
    DeviceID: "R:",
    DriveType: 5,
    VolumeName: "HL_DCP_DISC",
    VolumeSerialNumber: "99CC00DD",
    Size: 4700000000,
    FreeSpace: 0,
    ProviderName: null,
    FileSystem: "UDF",
    Access: 1,
  },
  {
    DeviceID: "Z:",
    DriveType: 4,
    VolumeName: null,
    VolumeSerialNumber: null,
    Size: 8000000000000,
    FreeSpace: 3100000000000,
    ProviderName: "\\\\nas-edit\\Media",
    FileSystem: "NTFS",
    Access: 0,
  },
  {
    DeviceID: "Y:",
    DriveType: 3,
    VolumeName: "Clone",
    VolumeSerialNumber: "33CC44DD",
    Size: 4000768323584,
    FreeSpace: 1,
    ProviderName: null,
    FileSystem: "NTFS",
    Access: 0,
  },
]);

const rows = z.array(win32LogicalDiskSchema).parse(parsePowerShellJson(WIN_JSON));
const bus = new Map([
  ["C", "NVMe"],
  ["D", "SATA"],
  ["E", "USB"],
  ["Y", "SATA"],
]);
const win = volumesFromWin32(rows, bus);
const byLetter = (letter: string): Volume => {
  const found = win.find((v) => v.mountPath === `${letter}:\\`);
  assert.ok(found, `no volume for ${letter}:`);
  return found;
};

// Every volume satisfies the shared contract.
for (const v of win) volumeSchema.parse(v);

// The empty card reader is left out; everything else is listed in letter order.
assert.deepEqual(
  win.map((v) => v.mountPath),
  ["C:\\", "D:\\", "E:\\", "G:\\", "R:\\", "Y:\\", "Z:\\"],
);

// Names read like Explorer's, with a fallback when a drive has no label.
assert.equal(byLetter("C").name, "Local Disk (C:)");
assert.equal(byLetter("D").name, "RAID_01 (D:)");
assert.equal(byLetter("Z").name, "nas-edit / Media (Z:)");

// Kinds: fixed disks are internal unless their bus says USB; removable, network, optical.
assert.equal(byLetter("C").kind, "internal");
assert.equal(byLetter("D").kind, "internal");
assert.equal(byLetter("E").kind, "external");
assert.equal(byLetter("G").kind, "external");
assert.equal(byLetter("Z").kind, "network");
assert.equal(byLetter("R").kind, "optical");
// Until the bus query answers, a USB hard drive reads as internal.
assert.equal(
  volumesFromWin32(rows, new Map()).find((v) => v.mountPath === "E:\\")?.kind,
  "internal",
);

// Size and free space, read-only and ejectable.
assert.equal(byLetter("D").totalBytes, 4000768323584);
assert.equal(byLetter("D").freeBytes, 1775789916160);
assert.equal(byLetter("R").readOnly, true);
assert.equal(byLetter("D").readOnly, false);
assert.deepEqual(
  win.filter((v) => v.ejectable).map((v) => v.mountPath),
  ["E:\\", "G:\\", "R:\\"],
);

// Ids come from the volume serial (stable when the letter changes), the UNC
// path for network drives, and stay unique when two disks share a serial.
assert.equal(byLetter("D").id, "win-33CC44DD");
assert.equal(byLetter("Z").id, "unc-\\\\nas-edit\\media");
assert.equal(byLetter("Y").id, "win-33CC44DD-Y");
assert.equal(new Set(win.map((v) => v.id)).size, win.length);
const moved = rows.map((r) => (r.DeviceID === "D:" ? { ...r, DeviceID: "K:" } : r));
assert.equal(volumesFromWin32(moved, bus).find((v) => v.mountPath === "K:\\")?.id, "win-33CC44DD");

// PowerShell prints nothing for no rows and a bare object for one.
assert.deepEqual(parsePowerShellJson(""), []);
assert.deepEqual(parsePowerShellJson("  \r\n"), []);
assert.equal(parsePowerShellJson('{"DeviceID":"C:","DriveType":3}').length, 1);
assert.throws(() =>
  z.array(win32LogicalDiskSchema).parse(parsePowerShellJson('[{"DriveType":"3"}]')),
);

// macOS and Linux, from systeminformation's shapes (not yet checked on real machines).
const fsSizes = z.array(siFsSizeSchema).parse([
  {
    fs: "/dev/disk3s1s1",
    type: "APFS",
    size: 2000000000000,
    used: 1,
    available: 412000000000,
    use: 80,
    mount: "/",
    rw: false,
  },
  {
    fs: "/dev/disk3s5",
    type: "APFS",
    size: 2000000000000,
    used: 1,
    available: 412000000000,
    use: 80,
    mount: "/System/Volumes/Data",
    rw: true,
  },
  {
    fs: "/dev/disk5s2",
    type: "HFS",
    size: 8000000000000,
    used: 1,
    available: 3100000000000,
    use: 61,
    mount: "/Volumes/RAID_01",
    rw: true,
  },
  {
    fs: "/dev/disk6s1",
    type: "ExFAT",
    size: 2000000000000,
    used: 1,
    available: 1320000000000,
    use: 34,
    mount: "/Volumes/Shuttle_A",
    rw: true,
  },
  {
    fs: "//guest@nas-edit/Media",
    type: "smbfs",
    size: 1,
    used: 1,
    available: 1,
    use: 1,
    mount: "/Volumes/Media",
    rw: true,
  },
]);
const devices = z.array(siBlockDeviceSchema).parse([
  {
    name: "disk3s1s1",
    mount: "/",
    label: "Macintosh HD",
    uuid: "AAAA-1111",
    removable: false,
    protocol: "Apple Fabric",
  },
  {
    name: "disk5s2",
    mount: "/Volumes/RAID_01",
    label: "RAID_01",
    uuid: "BBBB-2222",
    removable: false,
    protocol: "SATA",
  },
  {
    name: "disk6s1",
    mount: "/Volumes/Shuttle_A",
    label: "Shuttle_A",
    uuid: "CCCC-3333",
    removable: true,
    protocol: "USB",
  },
]);
const mac = volumesFromSysInfo("darwin", fsSizes, devices);
for (const v of mac) volumeSchema.parse(v);
assert.deepEqual(
  mac.map((v) => [v.name, v.kind, v.mountPath]),
  [
    ["Macintosh HD", "internal", "/"],
    ["RAID_01", "internal", "/Volumes/RAID_01"],
    ["Shuttle_A", "external", "/Volumes/Shuttle_A"],
    ["Media", "network", "/Volumes/Media"],
  ],
);
assert.equal(mac[0].id, "uuid-AAAA-1111");
assert.equal(mac[3].id, "mount-/Volumes/Media");
assert.equal(mac[2].ejectable, true);
assert.equal(mac[0].ejectable, false);

const linux = volumesFromSysInfo(
  "linux",
  z.array(siFsSizeSchema).parse([
    {
      fs: "/dev/nvme0n1p2",
      type: "ext4",
      size: 500000000000,
      available: 100000000000,
      mount: "/",
      rw: true,
    },
    {
      fs: "/dev/sdb1",
      type: "exfat",
      size: 64000000000,
      available: 1000000000,
      mount: "/media/dit/CARD_A003",
      rw: true,
    },
    { fs: "tmpfs", type: "tmpfs", size: 1, available: 1, mount: "/run/user/1000", rw: true },
  ]),
  [],
);
assert.deepEqual(
  linux.map((v) => v.name),
  ["System", "CARD_A003"],
);

// VolumeService: asks once, tells listeners only when something changed, and
// notices a mount through the cheap signature.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class FakeProvider implements VolumeProvider {
  onHint: (() => void) | null = null;
  queries = 0;
  mounted = win.slice(0, 2);
  query(): Promise<Volume[]> {
    this.queries += 1;
    return Promise.resolve(this.mounted);
  }
  signature(): Promise<string> {
    return Promise.resolve(this.mounted.map((v) => v.id).join(","));
  }
}

const provider = new FakeProvider();
const service = new VolumeService(provider);
let changes = 0;
service.onChange(() => {
  changes += 1;
});

assert.equal((await service.list()).length, 2);
await service.list();
assert.equal(provider.queries, 1, "the list is cached");
await service.refresh();
assert.equal(changes, 0, "nothing changed, nobody is told");
assert.equal(service.find(win[1].id)?.name, "RAID_01 (D:)");
assert.equal(service.find("nope"), null);

service.start();
await sleep(100);
provider.mounted = win.slice(0, 3);
const deadline = Date.now() + 5_000;
while (changes === 0 && Date.now() < deadline) await sleep(100);
service.stop();
assert.equal(changes, 1, "a newly mounted drive is announced once");
assert.equal((await service.list()).length, 3);

// The provider learning more (bus types) triggers a refresh too.
provider.mounted = win.slice(0, 1);
provider.onHint?.();
await sleep(50);
assert.equal(changes, 2);
assert.equal((await service.list()).length, 1);
