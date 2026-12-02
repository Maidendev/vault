import {
  DEFAULT_LIST_OPTIONS,
  MemoryFavoritesStore,
  SourceError,
  addFavorite,
  defaultLayout,
  isFavorite,
  isHidden,
  isProgramName,
  joinRelPath,
  movePanel,
  parentRelPath,
  parseLayout,
  relPathSegments,
  removeFavorite,
  togglePanel,
  zipNameFor,
  type Entry,
  type EntryRef,
  type Favorite,
  type FavoritesStore,
  type MenuCommand,
  type MenuState as MenuBarState,
  type Notice,
  type OpenWithApp,
  type PanelId,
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
import { Eye, Info, PanelLeft, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Breadcrumb } from "./browse/Breadcrumb";
import { EntryGrid } from "./browse/EntryGrid";
import { PanelToggles, ThumbSizeSlider } from "./browse/FilesToolbar";
import { DEFAULT_SIZE_STEP, MAX_SIZE_STEP, clampStep, parseStep } from "./browse/sizes";
import { parseLocation, useBrowser, type BrowserLocation } from "./browse/useBrowser";
import type { VaultHost } from "./host";
import { AppShell } from "./shell/AppShell";
import { ContextMenu, type MenuItem, type MenuState } from "./shell/ContextMenu";
import { DetailsPanel } from "./shell/DetailsPanel";
import { PreviewPanel } from "./shell/PreviewPanel";
import { Sidebar } from "./shell/Sidebar";
import { TopBar } from "./shell/TopBar";
import type { PanelSpec } from "./shell/Workspace";
import { parseBool, usePersisted } from "./storage";
import { cx, describeError, plural } from "./util";

interface VaultAppProps {
  /** Where files come from: LocalSource on desktop, MockSource (later CloudSource) on the web. */
  source: Source;
  /** Where pinned folders are kept. Without one, pins last until the app closes. */
  favorites?: FavoritesStore;
  /** The desktop shell's menu bar and file manager. The website has none. */
  host?: VaultHost;
}

const FAVORITES_KEY = ["favorites"];
const SIZE_HINT = "Ctrl + scroll over the files also changes the size";

/**
 * The whole app. The only things it knows about the outside world are the
 * Source, the favorites store and (on desktop) the host it is given.
 */
export function VaultApp({ source, favorites, host }: VaultAppProps) {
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
      <Browser source={source} favoritesStore={favorites ?? memoryFavorites} host={host} />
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
  host: VaultHost | undefined;
}

/** A folder the Pin command can act on, and what to call it. */
interface PinTarget {
  ref: EntryRef;
  name: string;
}

const icon = (Icon: LucideIcon) => <Icon size={14} aria-hidden="true" />;

function Browser({ source, favoritesStore, host }: BrowserProps) {
  const queryClient = useQueryClient();
  // Opens on the folder that was open last time (see the check below for when it's gone).
  const [lastLocation, setLastLocation] = usePersisted(
    `vault.location.${source.id}.v1`,
    parseLocation,
    () => null,
  );
  const browser = useBrowser(lastLocation);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [notice, setNotice] = useState<{ text: string; tone: Notice["tone"] } | null>(null);

  // Remembered between sessions on this computer.
  const [layout, setLayout] = usePersisted("vault.layout.v1", parseLayout, defaultLayout);
  const [sizeStep, setSizeStep] = usePersisted(
    "vault.thumbSize.v1",
    parseStep,
    () => DEFAULT_SIZE_STEP,
  );
  const [showHidden, setShowHidden] = usePersisted("vault.showHidden.v1", parseBool, () => false);
  // Where the slider goes back to when "Thumbnails" is chosen after the list.
  const lastGridStep = useRef(sizeStep > 0 ? sizeStep : DEFAULT_SIZE_STEP);
  const changeStep = (next: number) => {
    const step = clampStep(next);
    if (step > 0) lastGridStep.current = step;
    setSizeStep(step);
  };

  useEffect(() => {
    if (notice === null || notice.tone === "progress") return;
    const timer = window.setTimeout(() => setNotice(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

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
    queryKey: ["list", source.id, location?.volumeId ?? null, location?.path ?? null, showHidden],
    enabled: dir !== null,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      if (!dir) throw new SourceError("invalid", "No folder is open");
      return source.list(dir, { ...DEFAULT_LIST_OPTIONS, showHidden, cursor: pageParam });
    },
    getNextPageParam: (last) => last.nextCursor,
  });

  // Remember the open folder for next time.
  const { reset: resetBrowser } = browser;
  useEffect(() => {
    if (location) setLastLocation(location);
  }, [location, setLastLocation]);

  // The remembered folder may be gone (renamed, drive unplugged). Once it has either
  // opened or failed, stop treating it as remembered; if it failed, fall back to its
  // drive's top folder, or to the empty start screen if the drive isn't connected.
  const restoring = useRef(lastLocation !== null);
  useEffect(() => {
    if (!restoring.current || !location) return;
    if (volumesQuery.isSuccess && !volume) {
      restoring.current = false;
      resetBrowser(null);
    } else if (listing.isSuccess) {
      restoring.current = false;
    } else if (listing.isError) {
      restoring.current = false;
      if (location.path !== "") resetBrowser({ volumeId: location.volumeId, path: "" });
    }
  }, [location, volume, volumesQuery.isSuccess, listing.isSuccess, listing.isError, resetBrowser]);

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
    if (entry.kind === "folder") {
      if (location)
        go({ volumeId: location.volumeId, path: joinRelPath(location.path, entry.name) });
      return;
    }
    if (host) attempt(() => host.open(entry.ref), "Couldn't open that file.");
  };

  // The folder Pin acts on: the selected folder, otherwise the one that's open.
  const pinTarget: PinTarget | null =
    selected?.kind === "folder"
      ? { ref: selected.ref, name: selected.name }
      : dir && location && location.path !== ""
        ? { ref: dir, name: relPathSegments(location.path).at(-1) ?? "" }
        : null;
  const togglePin = (target: PinTarget) =>
    saveFavorites(
      isFavorite(allFavorites, target.ref)
        ? removeFavorite(allFavorites, target.ref)
        : addFavorite(allFavorites, { ref: target.ref, name: target.name }),
    );

  const attempt = (action: () => Promise<void>, failure: string) => {
    action().catch((e: unknown) =>
      setNotice({ text: e instanceof SourceError ? e.message : failure, tone: "error" }),
    );
  };
  const reveal = (ref: EntryRef) => {
    if (host) attempt(() => host.reveal(ref), "Couldn't show that in the file manager.");
  };
  const copyPath = (ref: EntryRef) => {
    if (host) attempt(() => host.copyPath(ref), "Couldn't copy that path.");
  };

  const menuToken = useRef(0);
  const compress = (refs: EntryRef[]) => {
    if (host) attempt(() => host.compress(refs), "The zip couldn't be made.");
  };

  /**
   * The right-click items for an entry. `apps` is the "Open with" list, or null
   * while it's still being looked up. The labels are the plan: "Compress to
   * “X.zip”" says what will be made and where.
   */
  const entryMenuItems = (entry: Entry, apps: OpenWithApp[] | null): MenuItem[] => {
    const line: MenuItem = { label: "", separator: true };
    const isFolder = entry.kind === "folder";
    const desktop = host;
    const opening: MenuItem[] = [];
    if (isFolder) {
      opening.push({ label: "Open", onSelect: () => open(entry) });
    } else if (desktop && !isProgramName(entry.name)) {
      opening.push({ label: "Open", onSelect: () => open(entry) });
      const choices: MenuItem[] =
        apps === null
          ? [{ label: "Looking for apps…", disabled: true }]
          : apps.length === 0
            ? [{ label: "No apps found", disabled: true }]
            : apps.map((app) => ({
                label: app.name,
                onSelect: () =>
                  attempt(
                    () => desktop.openWith(entry.ref, app.id),
                    `Couldn't open it with ${app.name}.`,
                  ),
              }));
      opening.push({
        label: "Open with",
        children: [
          ...choices,
          line,
          {
            label: "Choose another program…",
            onSelect: () =>
              attempt(() => desktop.chooseApp(entry.ref), "Couldn't open the program chooser."),
          },
        ],
      });
    }
    const making: MenuItem[] = desktop
      ? [
          {
            label: `Compress to “${zipNameFor([{ name: entry.name, isFolder }], "")}”`,
            onSelect: () => compress([entry.ref]),
          },
        ]
      : [];
    const pinning: MenuItem[] = isFolder
      ? [
          isFavorite(allFavorites, entry.ref)
            ? {
                label: "Remove from Favorites",
                onSelect: () => saveFavorites(removeFavorite(allFavorites, entry.ref)),
              }
            : {
                label: "Pin to Favorites",
                onSelect: () =>
                  saveFavorites(addFavorite(allFavorites, { ref: entry.ref, name: entry.name })),
              },
        ]
      : [];
    const finding: MenuItem[] = desktop
      ? [
          { label: desktop.revealLabel, onSelect: () => reveal(entry.ref) },
          { label: "Copy Path", onSelect: () => copyPath(entry.ref) },
        ]
      : [];
    return [opening, making, pinning, finding]
      .filter((group) => group.length > 0)
      .flatMap((group, i) => (i === 0 ? group : [line, ...group]));
  };

  // Right-click on an item in the Files area. "Open with" fills in once the apps are known.
  const entryMenu = (entry: Entry, x: number, y: number) => {
    setSelectedPath(entry.ref.path);
    const token = ++menuToken.current;
    const lookup = host !== undefined && entry.kind !== "folder" && !isProgramName(entry.name);
    const items = entryMenuItems(entry, lookup ? null : []);
    if (items.length > 0) setMenu({ x, y, items });
    if (lookup && host) {
      const fill = (apps: OpenWithApp[]) => {
        if (menuToken.current !== token) return; // a different menu is open by now
        setMenu((m) => (m ? { ...m, items: entryMenuItems(entry, apps) } : m));
      };
      host.openWithApps(entry.ref).then(fill, () => fill([]));
    }
  };

  // Right-click on a favorite in the sidebar.
  const openFavorite = (favorite: Favorite) =>
    go({ volumeId: favorite.ref.volumeId, path: favorite.ref.path });
  const favoriteMenu = (favorite: Favorite, x: number, y: number) => {
    menuToken.current += 1;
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

  // ----- The menu bar (desktop) -----

  const shown = (id: PanelId) => !isHidden(layout, id);
  const togglePanelFor = (id: PanelId) => setLayout((l) => togglePanel(l, id));

  const onCommand = (command: MenuCommand) => {
    switch (command.id) {
      case "openLocation":
        go({ volumeId: command.volumeId, path: command.path });
        return;
      case "go.back":
        setSelectedPath(null);
        browser.back();
        return;
      case "go.forward":
        setSelectedPath(null);
        browser.forward();
        return;
      case "go.up":
        if (location && location.path !== "") {
          go({ volumeId: location.volumeId, path: parentRelPath(location.path) });
        }
        return;
      case "view.refresh":
        void queryClient.invalidateQueries({ queryKey: ["list", source.id] });
        void queryClient.invalidateQueries({ queryKey: ["volumes", source.id] });
        return;
      case "view.thumbs.larger":
        changeStep(sizeStep + 1);
        return;
      case "view.thumbs.smaller":
        changeStep(sizeStep - 1);
        return;
      case "view.mode.grid":
        changeStep(lastGridStep.current);
        return;
      case "view.mode.list":
        changeStep(0);
        return;
      case "view.hidden.toggle":
        setShowHidden((on) => !on);
        return;
      case "panel.locations.toggle":
        togglePanelFor("locations");
        return;
      case "panel.preview.toggle":
        togglePanelFor("preview");
        return;
      case "panel.details.toggle":
        togglePanelFor("details");
        return;
      case "layout.reset":
        setLayout(defaultLayout());
        return;
      case "layout.previewBelow":
        setLayout((l) => movePanel(l, "preview", "bottom"));
        return;
      case "file.open":
        if (selected) open(selected);
        return;
      case "file.compress":
        if (selected) compress([selected.ref]);
        return;
      case "file.pin.toggle":
        if (pinTarget) togglePin(pinTarget);
        return;
      case "file.reveal": {
        const target = selected?.ref ?? dir;
        if (target) reveal(target);
        return;
      }
      case "file.copyPath": {
        const target = selected?.ref ?? dir;
        if (target) copyPath(target);
        return;
      }
    }
  };
  // The menu is subscribed to once; it always runs the latest handler.
  const latestCommand = useRef(onCommand);
  latestCommand.current = onCommand;
  useEffect(() => host?.onCommand((command) => latestCommand.current(command)), [host]);

  // Progress and results of zips and copies; folders are read again when something changed.
  useEffect(
    () =>
      host?.onNotice((n) => {
        setNotice({ text: n.text, tone: n.tone });
        if (n.refresh) void queryClient.invalidateQueries({ queryKey: ["list", source.id] });
      }),
    [host, queryClient, source.id],
  );

  // Tell the menu what's on screen, so items grey out and tick. The key is the
  // state serialised: it changes exactly when something the menu shows changes.
  const menuKey = JSON.stringify({
    canBack: browser.canBack,
    canForward: browser.canForward,
    canUp: location !== null && location.path !== "",
    hasFolder: dir !== null,
    hasSelection: selected !== null,
    selectionIsFolder: selected?.kind === "folder",
    pinned: pinTarget !== null && isFavorite(allFavorites, pinTarget.ref),
    canPin: pinTarget !== null,
    mode: sizeStep === 0 ? "list" : "grid",
    canLarger: sizeStep < MAX_SIZE_STEP,
    canSmaller: sizeStep > 0,
    showHidden,
    panels: {
      locations: shown("locations"),
      preview: shown("preview"),
      details: shown("details"),
    },
  } satisfies MenuBarState);
  useEffect(() => host?.setMenuState(JSON.parse(menuKey) as MenuBarState), [host, menuKey]);

  // ----- What's drawn -----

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

  const nearEnd = () => {
    if (listing.hasNextPage && !listing.isFetchingNextPage) void listing.fetchNextPage();
  };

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
      <EntryGrid
        source={source}
        entries={entries}
        selectedPath={selectedPath}
        sizeStep={sizeStep}
        onSizeStep={changeStep}
        onSelect={(entry) => setSelectedPath(entry.ref.path)}
        onOpen={open}
        onMenu={entryMenu}
        onBackground={() => setSelectedPath(null)}
        onNearEnd={nearEnd}
        onDragOut={host ? (entry) => host.startDrag([entry.ref]) : undefined}
      />
    );
  }

  // ----- Dropping files in from other apps -----
  // Onto the Files area copies into this folder; onto a folder card, into that folder.
  // The main process asks the person to confirm before anything is copied.
  const hovered = useRef<Element | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const folderUnder = (target: EventTarget): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>('[data-entry-kind="folder"]') : null;
  const stopHover = () => {
    hovered.current?.removeAttribute("data-drop-target");
    hovered.current = null;
    setDropActive(false);
  };
  const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!host || !dir || !carriesFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    const folder = folderUnder(e.target);
    if (folder !== hovered.current) {
      hovered.current?.removeAttribute("data-drop-target");
      folder?.setAttribute("data-drop-target", "true");
      hovered.current = folder;
    }
    setDropActive(folder === null);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) stopHover();
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!host || !dir || !carriesFiles(e)) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files);
    const into = folderUnder(e.target)?.dataset.entryPath;
    stopHover();
    if (files.length === 0) return;
    const target: EntryRef = into !== undefined ? { ...dir, path: into } : dir;
    attempt(() => host.dropFiles(target, files), "Couldn't copy those files.");
  };

  const panels: Record<PanelId, PanelSpec> = {
    locations: {
      icon: icon(PanelLeft),
      tone: "sidebar",
      content: (
        <Sidebar
          volumes={volumes}
          volumesState={volumesState}
          location={location}
          onOpenVolume={(v) => go({ volumeId: v.id, path: "" })}
          favorites={allFavorites.filter((f) => f.ref.sourceId === source.id)}
          onOpenFavorite={openFavorite}
          onFavoriteMenu={favoriteMenu}
        />
      ),
    },
    preview: {
      icon: icon(Eye),
      tone: "card",
      content: <PreviewPanel source={source} entry={selected} />,
    },
    details: {
      icon: icon(Info),
      tone: "card",
      content: <DetailsPanel source={source} entry={selected} volume={volume} />,
    },
  };

  return (
    <>
      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
      <AppShell
        layout={layout}
        onLayout={setLayout}
        panels={panels}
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
      >
        <div
          className="relative flex min-h-0 flex-1 flex-col"
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-card-border px-[18px] py-2.5 max-[560px]:px-3">
            <div className="min-w-0 flex-1 basis-[110px]">
              <h1 className="m-0 truncate text-[17px] font-bold" data-folder-title>
                {title ?? "Files"}
              </h1>
              <div className="truncate text-xs text-muted-foreground">
                {listing.isSuccess ? summary : " "}
              </div>
            </div>
            <div className="flex items-center gap-3" title={SIZE_HINT}>
              <ThumbSizeSlider step={sizeStep} onChange={changeStep} />
              <PanelToggles isShown={shown} onToggle={togglePanelFor} />
            </div>
          </div>
          {content}
          {listing.isSuccess && (
            <div
              aria-live="polite"
              className="flex items-center gap-3 border-t border-card-border px-[18px] py-2 text-xs text-muted-foreground max-[560px]:px-3"
            >
              <span className="truncate">
                {selected
                  ? `1 of ${plural(total, "item", "items")} selected`
                  : plural(total, "item", "items")}
              </span>
              {notice && (
                <span
                  className={cx(
                    "ml-auto truncate",
                    notice.tone === "error"
                      ? "text-error-text"
                      : notice.tone === "done"
                        ? "text-success-text"
                        : "text-foreground",
                  )}
                >
                  {notice.text}
                </span>
              )}
              {!notice && listing.isFetchingNextPage && (
                <span className="ml-auto">Loading more…</span>
              )}
            </div>
          )}
          {dropActive && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-2 z-20 flex items-end justify-center rounded-card border-2 border-dashed border-ring bg-primary/10 pb-6"
            >
              <span className="rounded-button bg-popover px-3 py-1.5 text-sm font-semibold shadow-lg">
                Drop to copy into “{title}”
              </span>
            </div>
          )}
        </div>
      </AppShell>
    </>
  );
}
