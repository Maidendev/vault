import { z } from "zod";

export const VOLUME_KINDS = [
  "internal",
  "external",
  "network",
  "optical",
  "cloud",
  "relay",
] as const;
export type VolumeKind = (typeof VOLUME_KINDS)[number];

export const volumeSchema = z.object({
  /** Stable across remounts: volume serial / UUID, not the mount path. */
  id: z.string().min(1).max(400),
  /** "RAID_01", "SERVER-2 (F:)". */
  name: z.string().min(1).max(400),
  /** "/Volumes/RAID_01", "D:\\", "\\\\nas-edit\\Media". */
  mountPath: z.string().min(1).max(4096),
  kind: z.enum(VOLUME_KINDS),
  totalBytes: z.number().min(0).nullable(),
  freeBytes: z.number().min(0).nullable(),
  readOnly: z.boolean(),
  ejectable: z.boolean(),
});
export type Volume = z.infer<typeof volumeSchema>;
