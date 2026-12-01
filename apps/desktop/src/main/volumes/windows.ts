import type { Volume } from "@maiden-vault/core";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  parsePowerShellJson,
  volumesFromWin32,
  win32BusRowSchema,
  win32LogicalDiskSchema,
} from "./parse";
import type { VolumeProvider } from "./service";

// Windows drives, asked for directly: one Win32_LogicalDisk query answers in
// about half a second with name, serial, size, free space and drive type.
// (The plan named `systeminformation`; measured here it took over three
// seconds and reported USB hard drives as internal, so Windows doesn't use it.)
//
// Commands are fixed strings passed as an argument array to powershell.exe by
// its full path. Nothing from the renderer or the disk is ever put in them.

const POWERSHELL = path.join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);

const UTF8 = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ";

const LOGICAL_DISKS =
  UTF8 +
  "Get-CimInstance Win32_LogicalDisk | " +
  "Select-Object DeviceID,DriveType,VolumeName,VolumeSerialNumber,Size,FreeSpace,ProviderName,FileSystem,Access | " +
  "ConvertTo-Json -Compress";

// Which bus each lettered partition's disk is on. Slower (about two seconds),
// so it runs in the background and only decides internal vs external.
const BUS_TYPES =
  UTF8 +
  "Get-Partition | Where-Object DriveLetter | ForEach-Object { " +
  "[pscustomobject]@{ Letter = [string]$_.DriveLetter; Bus = [string](Get-Disk -Number $_.DiskNumber).BusType } " +
  "} | ConvertTo-Json -Compress";

function powershell(command: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ["-NoProfile", "-NonInteractive", "-NoLogo", "-Command", command],
      { windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const PROBE_TIMEOUT_MS = 800;

export class WindowsVolumeProvider implements VolumeProvider {
  onHint: (() => void) | null = null;

  /** letter → { the volume serial it was read for, its bus } */
  private readonly bus = new Map<string, { serial: string; bus: string }>();
  private busQueryRunning = false;
  /** Letters whose last probe hasn't come back (a network drive that went away can hang). */
  private readonly probing = new Set<string>();
  private readonly lastProbe = new Map<string, string>();

  async query(): Promise<Volume[]> {
    const rows = z
      .array(win32LogicalDiskSchema)
      .parse(parsePowerShellJson(await powershell(LOGICAL_DISKS, 15_000)));

    const serialOf = (letter: string) =>
      rows.find((r) => r.DeviceID.toUpperCase() === `${letter}:`)?.VolumeSerialNumber ?? "";

    const busByLetter = new Map<string, string>();
    let missing = false;
    for (const row of rows) {
      if (row.DriveType !== 3) continue;
      const letter = row.DeviceID.toUpperCase()[0];
      const known = this.bus.get(letter);
      if (known && known.serial === (row.VolumeSerialNumber ?? ""))
        busByLetter.set(letter, known.bus);
      else missing = true;
    }
    if (missing) this.refreshBusTypes(serialOf);

    return volumesFromWin32(rows, busByLetter);
  }

  private refreshBusTypes(serialOf: (letter: string) => string): void {
    if (this.busQueryRunning) return;
    this.busQueryRunning = true;
    powershell(BUS_TYPES, 30_000)
      .then((stdout) => {
        const rows = z.array(win32BusRowSchema).parse(parsePowerShellJson(stdout));
        for (const row of rows) {
          const letter = row.Letter.toUpperCase();
          this.bus.set(letter, { serial: serialOf(letter), bus: row.Bus });
        }
        this.onHint?.();
      })
      .catch((e: unknown) => {
        // Without bus types every fixed disk reads as internal; browsing still works.
        console.warn("[volumes] bus type query failed:", e instanceof Error ? e.message : e);
      })
      .finally(() => {
        this.busQueryRunning = false;
      });
  }

  /**
   * Which drive letters answer right now. Cheap enough to ask every second,
   * so a plugged-in drive is noticed without running PowerShell in a loop.
   */
  async signature(): Promise<string> {
    await Promise.all(
      LETTERS.map(async (letter) => {
        if (this.probing.has(letter)) return;
        this.probing.add(letter);
        let timer: NodeJS.Timeout | undefined;
        const probe = fs
          .access(`${letter}:\\`)
          .then(
            () => "1",
            () => "0",
          )
          .finally(() => this.probing.delete(letter));
        const timeout = new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), PROBE_TIMEOUT_MS);
        });
        const result = await Promise.race([probe, timeout]);
        clearTimeout(timer);
        // A probe still hanging keeps its last answer, so a stuck network drive doesn't flap.
        if (result !== null) this.lastProbe.set(letter, result);
      }),
    );
    return LETTERS.map((letter) => this.lastProbe.get(letter) ?? "0").join("");
  }
}
