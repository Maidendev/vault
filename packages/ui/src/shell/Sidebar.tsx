import { type Favorite, type Volume } from "@maiden-vault/core";
import { Folder } from "lucide-react";
import type { ReactNode } from "react";
import type { BrowserLocation } from "../browse/useBrowser";
import { cx } from "../util";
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

interface FavoriteRowProps {
  favorite: Favorite;
  /** The drive it's on, or null while that drive isn't connected. */
  volume: Volume | null;
  active: boolean;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}

function FavoriteRow({ favorite, volume, active, onOpen, onMenu }: FavoriteRowProps) {
  const where = `${volume ? volume.name : "Drive not connected"} › ${favorite.ref.path.split("/").join(" › ")}`;
  return (
    <button
      type="button"
      onClick={onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(event.clientX, event.clientY);
      }}
      title={where}
      data-favorite-path={favorite.ref.path}
      aria-current={active ? "true" : undefined}
      className={cx(
        "flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left",
        active ? "bg-selected text-selected-foreground" : "hover:bg-accent",
      )}
    >
      <Folder
        size={15}
        className={cx("shrink-0", !active && "text-muted-foreground")}
        aria-hidden="true"
      />
      <span className={cx("min-w-0 truncate", !volume && "text-muted-foreground")}>
        {favorite.name}
      </span>
      {!volume && (
        <span className="ml-auto shrink-0 pl-1 text-[11px] text-muted-foreground">offline</span>
      )}
    </button>
  );
}

interface SidebarProps {
  volumes: Volume[];
  /** "loading" until the first answer; a message when drives couldn't be read. */
  volumesState: "loading" | "ready" | { error: string };
  /** The folder on show, to mark its drive and its favorite. */
  location: BrowserLocation | null;
  onOpenVolume: (volume: Volume) => void;
  favorites: Favorite[];
  onOpenFavorite: (favorite: Favorite) => void;
  /** Right-click on a favorite. */
  onFavoriteMenu: (favorite: Favorite, x: number, y: number) => void;
}

export function Sidebar({
  volumes,
  volumesState,
  location,
  onOpenVolume,
  favorites,
  onOpenFavorite,
  onFavoriteMenu,
}: SidebarProps) {
  const computer = volumes.filter((v) => v.kind !== "cloud");
  const cloud = volumes.filter((v) => v.kind === "cloud");
  const rows = (list: Volume[]) =>
    list.map((volume) => (
      <VolumeRow
        key={volume.id}
        volume={volume}
        selected={volume.id === location?.volumeId}
        onOpen={() => onOpenVolume(volume)}
      />
    ));

  return (
    <nav aria-label="Locations" className="flex flex-col gap-[18px] px-2.5 py-3.5">
      <SidebarSection title="Favorites">
        {favorites.length === 0 && <Hint>Right-click a folder and choose Pin to Favorites.</Hint>}
        {favorites.map((favorite) => (
          <FavoriteRow
            key={`${favorite.ref.volumeId}:${favorite.ref.path}`}
            favorite={favorite}
            volume={volumes.find((v) => v.id === favorite.ref.volumeId) ?? null}
            active={
              location?.volumeId === favorite.ref.volumeId && location.path === favorite.ref.path
            }
            onOpen={() => onOpenFavorite(favorite)}
            onMenu={(x, y) => onFavoriteMenu(favorite, x, y)}
          />
        ))}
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
