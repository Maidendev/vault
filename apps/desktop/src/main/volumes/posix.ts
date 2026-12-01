import type { Volume } from "@maiden-vault/core";
import fs from "node:fs/promises";
import si from "systeminformation";
import { z } from "zod";
import { siBlockDeviceSchema, siFsSizeSchema, volumesFromSysInfo } from "./parse";
import type { VolumeProvider } from "./service";

// macOS and Linux drives through `systeminformation`, as the plan says.
// VERIFY: this has not run on a Mac or on Linux yet (built and tested on
// Windows). Check names, kinds and eject detection on real hardware,
// including APFS volume groups and SMB shares, before relying on it.

export class PosixVolumeProvider implements VolumeProvider {
  onHint: (() => void) | null = null;

  private readonly platform: "darwin" | "linux";

  constructor(platform: "darwin" | "linux") {
    this.platform = platform;
  }

  async query(): Promise<Volume[]> {
    const [fsSizes, blockDevices] = await Promise.all([si.fsSize(), si.blockDevices()]);
    return volumesFromSysInfo(
      this.platform,
      z.array(siFsSizeSchema).parse(fsSizes),
      z.array(siBlockDeviceSchema).parse(blockDevices),
    );
  }

  /** What's mounted, cheaply: the names in /Volumes on macOS, the mount table on Linux. */
  async signature(): Promise<string> {
    try {
      if (this.platform === "darwin") return (await fs.readdir("/Volumes")).sort().join("|");
      return await fs.readFile("/proc/mounts", "utf8");
    } catch {
      return "";
    }
  }
}
