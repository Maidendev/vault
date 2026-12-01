import type { Volume } from "@maiden-vault/core";
import type { ReactNode } from "react";
import { VolumeRow } from "./VolumeRow";

export function SidebarSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5">
      <h2 className="m-0 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="m-0 px-2 py-1 text-xs text-muted-foreground">{children}</p>;
}

interface SidebarProps {
  volumes: Volume[];
  /** "loading" until the first answer; a message when drives couldn't be read. */
  volumesState: "loading" | "ready" | { error: string };
  selectedVolumeId: string | null;
  onOpenVolume: (volume: Volume) => void;
}

export function Sidebar({ volumes, volumesState, selectedVolumeId, onOpenVolume }: SidebarProps) {
  const computer = volumes.filter((v) => v.kind !== "cloud");
  const cloud = volumes.filter((v) => v.kind === "cloud");
  const rows = (list: Volume[]) =>
    list.map((volume) => (
      <VolumeRow
        key={volume.id}
        volume={volume}
        selected={volume.id === selectedVolumeId}
        onOpen={() => onOpenVolume(volume)}
      />
    ));

  return (
    <nav aria-label="Locations" className="flex flex-col gap-[18px] px-2.5 py-3.5">
      <SidebarSection title="Favorites">
        <Hint>Pinned folders will show here.</Hint>
      </SidebarSection>

      <SidebarSection title="This computer">
        {volumesState === "loading" && <Hint>Looking for drives…</Hint>}
        {typeof volumesState === "object" && <Hint>{volumesState.error}</Hint>}
        {volumesState === "ready" && computer.length === 0 && <Hint>No drives found.</Hint>}
        {rows(computer)}
      </SidebarSection>

      <SidebarSection title="Maiden Cloud">
        {cloud.length === 0 ? <Hint>Cloud folders arrive with sign-in.</Hint> : rows(cloud)}
      </SidebarSection>

      <SidebarSection title="Collections">
        <Hint>No collections yet.</Hint>
      </SidebarSection>
    </nav>
  );
}
