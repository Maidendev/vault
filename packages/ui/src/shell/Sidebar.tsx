import { relPathSegments, type Favorite, type Source, type Volume } from "@maiden-vault/core";
import { Folder } from "lucide-react";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import type { BrowserLocation } from "../browse/useBrowser";
import { usePersisted } from "../storage";
import { cx } from "../util";
import { Branch, Caret, treeKey, type TreeContext, type TreeScope } from "./FolderTree";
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
  /** The caret, when the drive is connected and the folder can be opened. */
  caret: ReactNode;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}

function FavoriteRow({ favorite, volume, active, caret, onOpen, onMenu }: FavoriteRowProps) {
  const where = `${volume ? volume.name : "Drive not connected"} › ${favorite.ref.path.split("/").join(" › ")}`;
  return (
    <div className="flex items-center gap-0.5">
      {caret ?? <span className="w-5 shrink-0" aria-hidden="true" />}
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
          "flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 py-1.5 text-left",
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
    </div>
  );
}

/** The open branches are remembered, as a short list of keys (see treeKey). */
const parseOpenBranches = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string").slice(-300) : [];

interface SidebarProps {
  source: Source;
  volumes: Volume[];
  /** "loading" until the first answer; a message when drives couldn't be read. */
  volumesState: "loading" | "ready" | { error: string };
  /** The folder on show, to mark it and to open the branches that lead to it. */
  location: BrowserLocation | null;
  showHidden: boolean;
  /** A drive's top folder (path "") or any folder in the tree was chosen. */
  onOpenFolder: (volumeId: string, path: string) => void;
  /** Right-click on a folder in a tree. */
  onFolderMenu: (volumeId: string, path: string, name: string, x: number, y: number) => void;
  favorites: Favorite[];
  onOpenFavorite: (favorite: Favorite) => void;
  /** Right-click on a favorite. */
  onFavoriteMenu: (favorite: Favorite, x: number, y: number) => void;
}

export function Sidebar({
  source,
  volumes,
  volumesState,
  location,
  showHidden,
  onOpenFolder,
  onFolderMenu,
  favorites,
  onOpenFavorite,
  onFavoriteMenu,
}: SidebarProps) {
  const [openList, setOpenList] = usePersisted("vault.tree.v1", parseOpenBranches, () => []);
  const expanded = useMemo(() => new Set(openList), [openList]);
  const toggle = useCallback(
    (key: string) =>
      setOpenList((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key])),
    [setOpenList],
  );

  // Moving to a folder (breadcrumb, double-click, a restored session) opens the branches
  // above it in the drive's tree, so the folder is always visible in the left column.
  const locVolume = location?.volumeId ?? null;
  const locPath = location?.path ?? null;
  useEffect(() => {
    if (locVolume === null || locPath === null) return;
    const segments = relPathSegments(locPath);
    const above = [""];
    for (let i = 1; i < segments.length; i += 1) above.push(segments.slice(0, i).join("/"));
    const keys = above.map((path) => treeKey("v", locVolume, path));
    setOpenList((list) => {
      const missing = keys.filter((k) => !list.includes(k));
      return missing.length === 0 ? list : [...list, ...missing];
    });
  }, [locVolume, locPath, setOpenList]);

  const ctx: TreeContext = {
    source,
    showHidden,
    expanded,
    onToggle: toggle,
    active: location,
    onOpen: onOpenFolder,
    onMenu: onFolderMenu,
  };

  const computer = volumes.filter((v) => v.kind !== "cloud");
  const cloud = volumes.filter((v) => v.kind === "cloud");
  const rows = (list: Volume[]) =>
    list.map((volume) => {
      const key = treeKey("v", volume.id, "");
      const open = expanded.has(key);
      return (
        <div key={volume.id}>
          <div className="flex items-start gap-0.5">
            <div className="pt-[5px]">
              <Caret open={open} label={volume.name} onToggle={() => toggle(key)} />
            </div>
            <div className="min-w-0 flex-1">
              <VolumeRow
                volume={volume}
                selected={volume.id === location?.volumeId && location.path === ""}
                onOpen={() => onOpenFolder(volume.id, "")}
                onMenu={(x, y) => onFolderMenu(volume.id, "", volume.name, x, y)}
              />
            </div>
          </div>
          {open && <Branch ctx={ctx} scope="v" volumeId={volume.id} path="" depth={1} />}
        </div>
      );
    });

  return (
    <nav aria-label="Locations" className="flex flex-col gap-[18px] px-2.5 py-3.5">
      <SidebarSection title="Favorites">
        {favorites.length === 0 && <Hint>Right-click a folder and choose Pin to Favorites.</Hint>}
        {favorites.map((favorite) => {
          const volume = volumes.find((v) => v.id === favorite.ref.volumeId) ?? null;
          const scope: TreeScope = "f";
          const key = treeKey(scope, favorite.ref.volumeId, favorite.ref.path);
          const open = expanded.has(key);
          return (
            <div key={`${favorite.ref.volumeId}:${favorite.ref.path}`}>
              <FavoriteRow
                favorite={favorite}
                volume={volume}
                active={
                  location?.volumeId === favorite.ref.volumeId &&
                  location.path === favorite.ref.path
                }
                caret={
                  volume ? (
                    <Caret open={open} label={favorite.name} onToggle={() => toggle(key)} />
                  ) : null
                }
                onOpen={() => onOpenFavorite(favorite)}
                onMenu={(x, y) => onFavoriteMenu(favorite, x, y)}
              />
              {volume && open && (
                <Branch
                  ctx={ctx}
                  scope={scope}
                  volumeId={favorite.ref.volumeId}
                  path={favorite.ref.path}
                  depth={1}
                />
              )}
            </div>
          );
        })}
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
