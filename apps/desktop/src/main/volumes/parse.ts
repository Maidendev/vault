import type { Volume, VolumeKind } from "@maiden-vault/core";
import { z } from "zod";

// Turning what the operating system reports into Volumes. Pure functions over
// parsed data, so they are tested with fixtures (tests/volumes.test.ts) and
// never run a command themselves.

// ── Windows ──────────────────────────────────────────────────────────────────

/** A row of `Get-CimInstance Win32_LogicalDisk`. */
export const win32LogicalDiskSchema = z.object({
  /** "C:" */
  DeviceID: z.string(),
  /** 2 removable · 3 fixed · 4 network · 5 optical · 6 RAM disk */
  DriveType: z.number().int(),
  VolumeName: z.string().nullish(),
  VolumeSerialNumber: z.string().nullish(),
  Size: z.number().nullish(),
  FreeSpace: z.number().nullish(),
  /** The UNC path of a mapped network drive: "\\\\nas-edit\\Media". */
  ProviderName: z.string().nullish(),
  FileSystem: z.string().nullish(),
  /** 1 = read-only. */
  Access: z.number().nullish(),
});
export type Win32LogicalDisk = z.infer<typeof win32LogicalDiskSchema>;

/** A row of the bus query: which bus the disk behind a drive letter sits on. */
export const win32BusRowSchema = z.object({ Letter: z.string(), Bus: z.string() });

/** ConvertTo-Json prints nothing for no rows and a bare object for one row. */
export function parsePowerShellJson(stdout: string): unknown[] {
  const text = stdout.trim();
  if (!text) return [];
  const parsed: unknown = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

/** Buses that mean "plugged in from outside". Thunderbolt disks report as NVMe and read as internal. */
const EXTERNAL_BUSES = new Set(["usb", "1394", "sd", "mmc"]);

const FALLBACK_NAMES: Readonly<Record<VolumeKind, string>> = {
  internal: "Local Disk",
  external: "USB Drive",
  network: "Network Drive",
  optical: "Disc",
  cloud: "Cloud",
  relay: "Remote",
};

/**
 * `busByLetter` maps "D" → "USB" | "SATA" | "NVMe"… and may be empty: a USB
 * hard drive then reads as internal until the (slower) bus query has answered.
 */
export function volumesFromWin32(
  rows: readonly Win32LogicalDisk[],
  busByLetter: ReadonlyMap<string, string>,
): Volume[] {
  const volumes: Volume[] = [];
  const seen = new Set<string>();

  for (const row of [...rows].sort((a, b) => a.DeviceID.localeCompare(b.DeviceID))) {
    const drive = row.DeviceID.toUpperCase();
    if (!/^[A-Z]:$/.test(drive)) continue;
    const letter = drive[0];
    const type = row.DriveType;
    if (type < 2 || type > 6) continue;
    // A card reader or disc drive with nothing in it.
    const hasMedia = (row.FileSystem ?? null) !== null || (row.Size ?? null) !== null;
    if (!hasMedia && type !== 4) continue;

    const bus = (busByLetter.get(letter) ?? "").toLowerCase();
    let kind: VolumeKind = "internal";
    if (type === 4) kind = "network";
    else if (type === 5) kind = "optical";
    else if (type === 2 || EXTERNAL_BUSES.has(bus)) kind = "external";

    const serial = row.VolumeSerialNumber?.trim() || null;
    const provider = row.ProviderName?.trim() || null;
    let id = serial
      ? `win-${serial.toUpperCase()}`
      : provider
        ? `unc-${provider.toLowerCase()}`
        : `drive-${letter}`;
    if (seen.has(id)) id = `${id}-${letter}`;
    seen.add(id);

    const label =
      row.VolumeName?.trim() ||
      (provider ? provider.replace(/^\\\\/, "").split("\\").join(" / ") : "") ||
      FALLBACK_NAMES[kind];

    volumes.push({
      id,
      name: `${label} (${drive})`,
      mountPath: `${drive}\\`,
      kind,
      totalBytes: row.Size ?? null,
      freeBytes: row.FreeSpace ?? null,
      readOnly: row.Access === 1 || type === 5,
      ejectable: kind === "external" || kind === "optical",
    });
  }
  return volumes;
}

// ── macOS and Linux (systeminformation) ──────────────────────────────────────
// VERIFY on a Mac and on Linux: written from systeminformation's documented
// shapes and tested only against made-up fixtures. Nothing here has run on
// either system yet.

export const siFsSizeSchema = z.object({
  fs: z.string(),
  type: z.string().nullish(),
  size: z.number().nullish(),
  available: z.number().nullish(),
  mount: z.string(),
  rw: z.boolean().nullish(),
});

export const siBlockDeviceSchema = z.object({
  mount: z.string().nullish(),
  label: z.string().nullish(),
  uuid: z.string().nullish(),
  removable: z.boolean().nullish(),
  protocol: z.string().nullish(),
});

const NETWORK_FILE_SYSTEMS = new Set([
  "smbfs",
  "cifs",
  "nfs",
  "nfs4",
  "afpfs",
  "webdav",
  "fuse.sshfs",
  "9p",
]);
const OPTICAL_FILE_SYSTEMS = new Set(["iso9660", "udf", "cd9660"]);
const LINUX_MOUNT_ROOTS = ["/media/", "/mnt/", "/run/media/"];

export function volumesFromSysInfo(
  platform: "darwin" | "linux",
  fsSizes: readonly z.infer<typeof siFsSizeSchema>[],
  blockDevices: readonly z.infer<typeof siBlockDeviceSchema>[],
): Volume[] {
  const volumes: Volume[] = [];
  const seen = new Set<string>();

  for (const fsRow of fsSizes) {
    const mount = fsRow.mount;
    const isRoot = mount === "/";
    const shown =
      isRoot ||
      (platform === "darwin"
        ? mount.startsWith("/Volumes/")
        : LINUX_MOUNT_ROOTS.some((root) => mount.startsWith(root)));
    if (!shown || seen.has(mount)) continue;
    seen.add(mount);

    const device = blockDevices.find((d) => d.mount === mount);
    const fsType = (fsRow.type ?? "").toLowerCase();
    let kind: VolumeKind = "internal";
    if (NETWORK_FILE_SYSTEMS.has(fsType)) kind = "network";
    else if (OPTICAL_FILE_SYSTEMS.has(fsType)) kind = "optical";
    else if (device?.removable || (device?.protocol ?? "").toLowerCase() === "usb")
      kind = "external";

    const label = device?.label?.trim();
    const name = isRoot
      ? label || (platform === "darwin" ? "Macintosh HD" : "System")
      : mount.slice(mount.lastIndexOf("/") + 1) || mount;

    volumes.push({
      id: device?.uuid ? `uuid-${device.uuid}` : `mount-${mount}`,
      name,
      mountPath: mount,
      kind,
      totalBytes: fsRow.size ?? null,
      freeBytes: fsRow.available ?? null,
      readOnly: fsRow.rw === false,
      ejectable: !isRoot && (kind === "external" || kind === "optical"),
    });
  }
  return volumes;
}
