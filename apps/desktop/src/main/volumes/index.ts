import { PosixVolumeProvider } from "./posix";
import { VolumeService, type VolumeProvider } from "./service";
import { WindowsVolumeProvider } from "./windows";

export { VolumeService } from "./service";

export function createVolumeProvider(platform: NodeJS.Platform = process.platform): VolumeProvider {
  if (platform === "win32") return new WindowsVolumeProvider();
  return new PosixVolumeProvider(platform === "darwin" ? "darwin" : "linux");
}

export function createVolumeService(): VolumeService {
  return new VolumeService(createVolumeProvider());
}
