import type { EntryKind, VolumeKind } from "@maiden-vault/core";
import {
  AudioLines,
  Captions,
  Cloud,
  Disc,
  File,
  FileText,
  Film,
  Folder,
  HardDrive,
  Image,
  Images,
  Package,
  Server,
  Usb,
  type LucideIcon,
} from "lucide-react";

const VOLUME_ICONS: Readonly<Record<VolumeKind, LucideIcon>> = {
  internal: HardDrive,
  external: Usb,
  network: Server,
  optical: Disc,
  cloud: Cloud,
  relay: Server,
};

const ENTRY_ICONS: Readonly<Record<EntryKind, LucideIcon>> = {
  folder: Folder,
  video: Film,
  audio: AudioLines,
  image: Image,
  sequence: Images,
  caption: Captions,
  package: Package,
  document: FileText,
  other: File,
};

interface IconProps {
  size?: number;
  className?: string;
}

export function VolumeIcon({ kind, size = 15, className }: IconProps & { kind: VolumeKind }) {
  const Icon = VOLUME_ICONS[kind];
  return <Icon size={size} className={className} aria-hidden="true" />;
}

export function EntryIcon({ kind, size = 15, className }: IconProps & { kind: EntryKind }) {
  const Icon = ENTRY_ICONS[kind];
  return <Icon size={size} className={className} aria-hidden="true" />;
}
