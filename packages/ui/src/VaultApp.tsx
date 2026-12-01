import {
  DEFAULT_LIST_OPTIONS,
  MemoryFavoritesStore,
  SourceError,
  addFavorite,
  isFavorite,
  joinRelPath,
  relPathSegments,
  removeFavorite,
  type Entry,
  type EntryRef,
  type Favorite,
  type FavoritesStore,
  type Source,
  type Volume,
} from "@maiden-vault/core";
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Breadcrumb } from "./browse/Breadcrumb";
import { EntryGrid } from "./browse/EntryGrid";
import { useBrowser, type BrowserLocation } from "./browse/useBrowser";
import { AppShell } from "./shell/AppShell";
import { ContextMenu, type MenuState } from "./shell/ContextMenu";
import { Inspector } from "./shell/Inspector";
import { Sidebar } from "./shell/Sidebar";
import { TopBar } from "./shell/TopBar";
import { describeError, plural } from "./util";

interface VaultAppProps {
  /** Where files come from: LocalSource on desktop, MockSource (later CloudSource) on the web. */
  source: Source;
  /** Where pinned folders are kept. Without one, pins last until the app closes. */
  favorites?: FavoritesStore;
}

const FAVORITES_KEY = ["favorites"];

/**
 * The whole app. The only things it knows about the outside world are the
 * Source and the favorites store it is given.
 */
export function VaultApp({ source, favorites }: VaultAppProps) {
  const [memoryFavorites] = useState(() => new MemoryFavoritesStore());
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5_000 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Browser source={source} favoritesStore={favorites ?? memoryFavorites} />
    </QueryClientProvider>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex flex-1 items-center justify-center p-10 text-center text-muted-foreground"
      role="status"
    >
      {children}
    </div>
  );
}

interface BrowserProps {
  source: Source;
  favoritesStore: FavoritesStore;
}

function Browser({ source, favoritesStore }: BrowserProps) {
  const queryClient = useQueryClient();
  const browser = useBrowser();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const favoritesQuery = useQuery({
    queryKey: FAVORITES_KEY,
    queryFn: () => favoritesStore.load(),
    staleTime: Infinity,
  });
  const allFavorites: Favorite[] = favoritesQuery.data ?? [];
  // Show the change at once, save it, and re-read what was really kept if saving fails.
  const saveFavorites = (next: Favorite[]) => {
    queryClient.setQueryData(FAVORITES_KEY, next);
    favoritesStore.save(next).catch(() => {
      void queryClient.invalidateQueries({ queryKey: FAVORITES_KEY });
    });
  };

  const volumesQuery = useQuery({
    queryKey: ["volumes", source.id],
    queryFn: () => source.listVolumes(),
  });

  // A drive was mounted or ejected: ask again, and re-read the open folder.
  useEffect(
    () =>
      source.watchVolumes(() => {
        void queryClient.invalidateQueries({ queryKey: ["volumes", source.id] });
        void queryClient.invalidateQueries({ queryKey: ["list", source.id] });
      }),
    [source, queryClient],
  );

  const volumes: Volume[] = volumesQuery.data ?? [];
  const location = browser.location;
  const volume = location ? (volumes.find((v) => v.id === location.volumeId) ?? null) : null;
  const dir: EntryRef | null =
    location && volume ? { sourceId: source.id, volumeId: volume.id, path: location.path } : null;

  const listing = useInfiniteQuery({
    queryKey: ["list", source.id, location?.volumeId ?? null, location?.path ?? null],
    enabled: dir !== null,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      if (!dir) throw new SourceError("invalid", "No folder is open");
      return source.list(dir, { ...DEFAULT_LIST_OPTIONS, cursor: pageParam });
    },
    getNextPageParam: (last) => last.nextCursor,
  });

  const pages = listing.data?.pages ?? [];
  const entries: Entry[] = pages.flatMap((page) => page.entries);
  const total = pages[0]?.total ?? 0;
  const skipped = pages[0]?.skipped ?? 0;
  const selected = entries.find((entry) => entry.ref.path === selectedPath) ?? null;

  const go = (to: BrowserLocation) => {
    setSelectedPath(null);
    browser.navigate(to);
  };
  const open = (entry: Entry) => {
    if (entry.kind === "folder" && location) {
      go({ volumeId: location.volumeId, path: joinRelPath(location.path, entry.name) });
    }
  };

  // Right-click on a folder in the grid.
  const entryMenu = (entry: Entry, x: number, y: number) => {
    if (entry.kind !== "folder") return;
    setSelectedPath(entry.ref.path);
    const pinned = isFavorite(allFavorites, entry.ref);
    setMenu({
      x,
      y,
      items: [
        { label: "Open", onSelect: () => open(entry) },
        pinned
          ? {
              label: "Remove from Favorites",
              onSelect: () => saveFavorites(removeFavorite(allFavorites, entry.ref)),
            }
          : {
              label: "Pin to Favorites",
              onSelect: () =>
                saveFavorites(addFavorite(allFavorites, { ref: entry.ref, name: entry.name })),
            },
      ],
    });
  };

  // Right-click on a favorite in the sidebar.
  const openFavorite = (favorite: Favorite) =>
    go({ volumeId: favorite.ref.volumeId, path: favorite.ref.path });
  const favoriteMenu = (favorite: Favorite, x: number, y: number) => {
    setMenu({
      x,
      y,
      items: [
        { label: "Open", onSelect: () => openFavorite(favorite) },
        {
          label: "Remove from Favorites",
          onSelect: () => saveFavorites(removeFavorite(allFavorites, favorite.ref)),
        },
      ],
    });
  };

  const volumesState = volumesQuery.isPending
    ? "loading"
    : volumesQuery.isError
      ? { error: describeError(volumesQuery.error) }
      : "ready";

  const title = location && volume ? (relPathSegments(location.path).at(-1) ?? volume.name) : null;
  const summary = [
    plural(total, "item", "items"),
    entries.length < total ? `showing ${entries.length.toLocaleString("en-US")}` : null,
    skipped > 0 ? `${plural(skipped, "item", "items")} couldn't be read` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  let content: ReactNode;
  if (!location) {
    content = <Message>Choose a drive on the left to see what's on it.</Message>;
  } else if (!volume) {
    content = (
      <Message>
        {volumesQuery.isPending ? "Looking for drives…" : "This drive is no longer connected."}
      </Message>
    );
  } else if (listing.isPending) {
    content = <Message>Reading folder…</Message>;
  } else if (listing.isError) {
    content = <Message>{describeError(listing.error)}</Message>;
  } else if (entries.length === 0) {
    content = (
      <Message>{skipped > 0 ? "Nothing here could be read." : "This folder is empty."}</Message>
    );
  } else {
    content = (
      <div className="min-h-0 flex-1 overflow-y-auto" data-entry-count={entries.length}>
        <EntryGrid
          entries={entries}
          selectedPath={selectedPath}
          onSelect={(entry) => setSelectedPath(entry.ref.path)}
          onOpen={open}
          onMenu={entryMenu}
        />
        {listing.hasNextPage && (
          <div className="flex justify-center pb-6">
            <button
              type="button"
              onClick={() => void listing.fetchNextPage()}
              disabled={listing.isFetchingNextPage}
              className="h-8 rounded-button border border-border bg-raised px-3 enabled:hover:bg-accent"
            >
              {listing.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
      <AppShell
        topBar={
          <TopBar
            canBack={browser.canBack}
            canForward={browser.canForward}
            onBack={() => {
              setSelectedPath(null);
              browser.back();
            }}
            onForward={() => {
              setSelectedPath(null);
              browser.forward();
            }}
            breadcrumb={
              <Breadcrumb
                volume={volume}
                path={location?.path ?? ""}
                onOpen={(path) => {
                  if (location) go({ volumeId: location.volumeId, path });
                }}
              />
            }
          />
        }
        sidebar={
          <Sidebar
            volumes={volumes}
            volumesState={volumesState}
            location={location}
            onOpenVolume={(v) => go({ volumeId: v.id, path: "" })}
            favorites={allFavorites.filter((f) => f.ref.sourceId === source.id)}
            onOpenFavorite={openFavorite}
            onFavoriteMenu={favoriteMenu}
          />
        }
        inspector={<Inspector entry={selected} volume={volume} />}
      >
        {title !== null && (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b border-card-border px-[18px] py-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h1 className="m-0 truncate text-[17px] font-bold" data-folder-title>
                {title}
              </h1>
              <div className="text-xs text-muted-foreground">
                {listing.isSuccess ? summary : " "}
              </div>
            </div>
          </div>
        )}
        {content}
        {title !== null && listing.isSuccess && (
          <div className="flex items-center gap-3 border-t border-card-border px-[18px] py-2.5 text-xs text-muted-foreground">
            {selected
              ? `1 of ${plural(total, "item", "items")} selected`
              : plural(total, "item", "items")}
          </div>
        )}
      </AppShell>
    </>
  );
}
