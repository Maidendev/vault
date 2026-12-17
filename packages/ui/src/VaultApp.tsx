import {
  DEFAULT_LIST_OPTIONS,
  EMPTY_SELECTION,
  MemoryFavoritesStore,
  SourceError,
  addFavorite,
  coveringIndex,
  defaultLayout,
  formatBytes,
  isFavorite,
  isHidden,
  isProgramName,
  movePanel,
  parentRelPath,
  parseLayout,
  pruneSelection,
  relPathSegments,
  scriptFormatForName,
  removeFavorite,
  selectAll,
  selectItem,
  togglePanel,
  zipNameFor,
  type Entry,
  type EntryRef,
  type Favorite,
  type FavoritesStore,
  type ContentControl,
  type ContentStatus,
  type IndexedFolderStatus,
  type IndexingAction,
  type MenuCommand,
  type MenuState as MenuBarState,
  type Notice,
  type TransferMode,
  type TransferProgress,
  type OpenWithApp,
  type PanelId,
  type SelectModifiers,
  type Selection,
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
import {
  Clapperboard,
  Eye,
  FolderPlus,
  Info,
  PanelLeft,
  ScanSearch,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { Breadcrumb } from "./browse/Breadcrumb";
import { EntryGrid } from "./browse/EntryGrid";
import { PanelToggles, ThumbSizeSlider } from "./browse/FilesToolbar";
import { DEFAULT_SIZE_STEP, MAX_SIZE_STEP, clampStep, parseStep } from "./browse/sizes";
import { parseLocation, useBrowser, type BrowserLocation } from "./browse/useBrowser";
import type { VaultHost } from "./host";
import { AppShell } from "./shell/AppShell";
import { BatchRenameDialog } from "./shell/BatchRenameDialog";
import { CollectDialog, collectNameFrom } from "./shell/CollectDialog";
import { ContentSendDialog } from "./shell/ContentSendDialog";
import { SceneFoldersDialog } from "./shell/SceneFoldersDialog";
import { SceneSortDialog } from "./shell/SceneSortDialog";
import { ContextMenu, type MenuItem, type MenuState } from "./shell/ContextMenu";
import { DetailsPanel } from "./shell/DetailsPanel";
import { TREE_QUERY } from "./shell/FolderTree";
import { PreviewPanel } from "./shell/PreviewPanel";
import { Sidebar } from "./shell/Sidebar";
import { TopBar } from "./shell/TopBar";
import { TransferPanel } from "./shell/TransferPanel";
import type { PanelSpec } from "./shell/Workspace";
import { parseBool, usePersisted } from "./storage";
import { useDebounced } from "./useDebounced";
import { KIND_LABELS, cx, describeError, formatCount, plural } from "./util";

interface VaultAppProps {
  /** Where files come from: LocalSource on desktop, MockSource (later CloudSource) on the web. */
  source: Source;
  /** Where pinned folders are kept. Without one, pins last until the app closes. */
  favorites?: FavoritesStore;
  /** The desktop shell's menu bar and file manager. The website has none. */
  host?: VaultHost;
}

const FAVORITES_KEY = ["favorites"];
const SCRIPT_ATTACHMENTS_KEY = ["scriptAttachments"];
const INDEXED_FOLDERS_KEY = ["indexedFolders"];
const CONTENT_STATUS_KEY = ["contentStatus"];

/** How sending clips for content search is going, in a few words. */
function contentSummary(status: ContentStatus): string {
  const parts = [
    status.ready > 0 ? `${formatCount(status.ready)} ready` : "",
    status.working > 0 ? `${formatCount(status.working)} being indexed` : "",
    status.waiting > 0 ? `${formatCount(status.waiting)} waiting` : "",
    status.failed > 0 ? `${formatCount(status.failed)} failed` : "",
  ].filter(Boolean);
  const text = parts.length > 0 ? parts.join(" · ") : "nothing sent yet";
  return `Content search: ${text}${status.paused ? " (paused)" : ""}`;
}

/** What a pass over an indexed folder found, in a few words. */
function indexSummary(item: IndexedFolderStatus): string {
  if (item.scanning) return "Looking through it now…";
  if (item.scan === null) return item.state === "paused" ? "Paused" : "Not looked through yet";
  const found = `${formatCount(item.scan.clips)} ${item.scan.clips === 1 ? "clip" : "clips"} in ${formatCount(item.scan.files)} ${item.scan.files === 1 ? "file" : "files"}, ${formatBytes(item.scan.bytes)}`;
  return item.state === "paused" ? `Paused · ${found}` : found;
}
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

/** The most files "Open" will start at once; more than this is almost always a slip. */
const MAX_OPEN_AT_ONCE = 10;
/** The most matches a search asks for. */
const SEARCH_LIMIT = 1000;

/** The Details panel when several items are selected: what they add up to. */
function SelectionSummary({ entries }: { entries: Entry[] }) {
  const kinds = new Map<string, number>();
  let bytes = 0;
  for (const entry of entries) {
    kinds.set(entry.kind, (kinds.get(entry.kind) ?? 0) + 1);
    bytes += entry.size ?? 0;
  }
  return (
    <div className="px-3.5 py-3 text-xs" data-selection-summary>
      <p className="m-0 text-[13px] font-semibold">
        {plural(entries.length, "item", "items")} selected
      </p>
      <p className="m-0 mt-1 text-muted-foreground">
        {[...kinds]
          .map(
            ([kind, n]) =>
              `${n.toLocaleString("en-US")} ${KIND_LABELS[kind as Entry["kind"]].toLowerCase()}`,
          )
          .join(" · ")}
        {bytes > 0 ? ` · ${formatBytes(bytes)} in files` : ""}
      </p>
      <ul className="m-0 mt-3 list-none space-y-1 p-0 font-mono text-[11.5px]">
        {entries.slice(0, 12).map((entry) => (
          <li key={entry.ref.path} className="truncate" title={entry.name}>
            {entry.name}
          </li>
        ))}
        {entries.length > 12 && (
          <li className="font-sans text-muted-foreground">
            …and {(entries.length - 12).toLocaleString("en-US")} more
          </li>
        )}
      </ul>
    </div>
  );
}

function Browser({ source, favoritesStore, host }: BrowserProps) {
  const queryClient = useQueryClient();
  // Opens on the folder that was open last time (see the check below for when it's gone).
  const [lastLocation, setLastLocation] = usePersisted(
    `vault.location.${source.id}.v1`,
    parseLocation,
    () => null,
  );
  const browser = useBrowser(lastLocation);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [searchText, setSearchText] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [renaming, setRenaming] = useState<Entry[] | null>(null);
  // The items the Collect dialog is open for.
  const [collecting, setCollecting] = useState<Entry[] | null>(null);
  /** The folder whose content-search estimate is open. */
  const [contentFolder, setContentFolder] = useState<{ ref: EntryRef; name: string } | null>(null);
  // The script the Scene Folders dialog is open for.
  const [sceneScript, setSceneScript] = useState<Entry | null>(null);
  // The folder (with a script attached) whose files are being sorted; `refs` null = every loose file in it.
  const [sceneSort, setSceneSort] = useState<{ parent: EntryRef; refs: EntryRef[] | null } | null>(
    null,
  );
  const closeMenu = useCallback(() => setMenu(null), []);
  const [notice, setNotice] = useState<{ text: string; tone: Notice["tone"] } | null>(null);
  // What Cut or Copy remembered (nothing changes until Paste), and the copy, move or
  // delete that is running now.
  const [clipboard, setClipboard] = useState<{ mode: TransferMode; refs: EntryRef[] } | null>(null);
  const [transfer, setTransfer] = useState<TransferProgress | null>(null);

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
  // Which folders have a script attached (desktop only).
  const attachmentsQuery = useQuery({
    queryKey: SCRIPT_ATTACHMENTS_KEY,
    queryFn: () => (host ? host.scriptAttachments() : Promise.resolve([])),
    enabled: host !== undefined,
    staleTime: Infinity,
  });
  const attachments = attachmentsQuery.data ?? [];
  // Which folders and drives Indexing is switched on for (desktop only). Asked again every
  // two seconds while a pass is running, so the counts appear when it ends.
  const indexedQuery = useQuery({
    queryKey: INDEXED_FOLDERS_KEY,
    queryFn: () => (host ? host.indexedFolders() : Promise.resolve([])),
    enabled: host !== undefined,
    staleTime: Infinity,
    refetchInterval: (query) => (query.state.data?.some((item) => item.scanning) ? 2000 : false),
  });
  const indexed: IndexedFolderStatus[] = indexedQuery.data ?? [];
  // Content search (desktop only, and only in a copy built with it). Asked again every few
  // seconds while clips are on their way.
  const contentQuery = useQuery({
    queryKey: CONTENT_STATUS_KEY,
    queryFn: () => (host ? host.contentStatus() : Promise.resolve(null)),
    enabled: host !== undefined,
    staleTime: Infinity,
    refetchInterval: (query) => {
      const status = query.state.data;
      return status && (status.waiting > 0 || status.working > 0 || status.current) ? 3000 : false;
    },
  });
  const contentSearch: ContentStatus | null = contentQuery.data?.available
    ? contentQuery.data
    : null;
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

  /** Read folders again: the open folder, search results and the tree in the left column. */
  const refreshFolders = useCallback(() => {
    for (const key of ["list", "search", TREE_QUERY]) {
      void queryClient.invalidateQueries({ queryKey: [key, source.id] });
    }
  }, [queryClient, source.id]);

  // A drive was mounted or ejected: ask again, and re-read the open folder.
  useEffect(
    () =>
      source.watchVolumes(() => {
        void queryClient.invalidateQueries({ queryKey: ["volumes", source.id] });
        refreshFolders();
      }),
    [source, queryClient, refreshFolders],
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

  // Search: names in the open folder and everything inside it. Waits for a pause in typing.
  const searchTerm = useDebounced(searchText.trim(), 300);
  const searching = searchTerm !== "" && dir !== null;
  const searchQuery = useQuery({
    queryKey: ["search", source.id, location?.volumeId ?? null, location?.path ?? null, searchTerm],
    enabled: searching,
    queryFn: () => {
      if (!dir) throw new SourceError("invalid", "No folder is open");
      return source.search({
        text: searchTerm,
        scope: dir,
        kinds: null,
        ratingMin: null,
        unrated: false,
        labels: null,
        qcVerdicts: null,
        addedSince: null,
        cursor: null,
        limit: SEARCH_LIMIT,
      });
    },
  });

  const pages = listing.data?.pages ?? [];
  const entries: Entry[] = useMemo(
    () =>
      searching
        ? (searchQuery.data?.entries ?? [])
        : (listing.data?.pages ?? []).flatMap((page) => page.entries),
    [searching, searchQuery.data, listing.data],
  );
  const total = pages[0]?.total ?? 0;
  const skipped = pages[0]?.skipped ?? 0;

  // What's selected. Items are named by path, and the selection is kept in display order.
  const order = useMemo(() => entries.map((entry) => entry.ref.path), [entries]);
  const selectedSet = useMemo(() => new Set(selection.paths), [selection.paths]);
  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedSet.has(entry.ref.path)),
    [entries, selectedSet],
  );
  // The one selected item, when exactly one is: what Details, Pin and "Show in Explorer" act on.
  const selected = selectedEntries.length === 1 ? (selectedEntries[0] ?? null) : null;

  // The folder is read again after a change (a rename, a new zip): drop what is no longer
  // there, and, after a rename, select the items under their new names once they appear.
  const pendingSelect = useRef<string[] | null>(null);
  useEffect(() => {
    const pending = pendingSelect.current;
    if (pending) {
      const present = pending.filter((path) => order.includes(path));
      if (present.length > 0) {
        pendingSelect.current = null;
        setSelection({ paths: present, anchor: present[0] ?? null, focus: present[0] ?? null });
      }
      return;
    }
    setSelection((current) => pruneSelection(current, order));
  }, [order]);

  const select = (entry: Entry, mods: SelectModifiers) =>
    setSelection((current) => selectItem(current, order, entry.ref.path, mods));
  const clearSelection = () => setSelection(EMPTY_SELECTION);
  /** Back to an empty selection and no search: what moving to another folder does. */
  const clearAll = () => {
    pendingSelect.current = null;
    setSelection(EMPTY_SELECTION);
    setSearchText("");
  };

  const go = (to: BrowserLocation) => {
    clearAll();
    browser.navigate(to);
  };
  const open = (entry: Entry) => {
    if (entry.kind === "folder") {
      go({ volumeId: entry.ref.volumeId, path: entry.ref.path });
      return;
    }
    if (host) attempt(() => host.open(entry.ref), "Couldn't open that file.");
  };
  /** Open each file in its own app; folders are skipped, and a long list is refused. */
  const openMany = (targets: Entry[]) => {
    const files = targets.filter((t) => t.kind !== "folder" && !isProgramName(t.name));
    if (files.length > MAX_OPEN_AT_ONCE) {
      setNotice({
        text: `Select ${MAX_OPEN_AT_ONCE} files or fewer to open them together.`,
        tone: "error",
      });
      return;
    }
    for (const file of files) open(file);
  };
  const startRename = (targets: Entry[]) => {
    if (targets.length > 0) setRenaming(targets);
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

  // Cut, Copy, Paste and Delete. Cut and Copy only remember the choice; the main process
  // lists what will happen and asks before Paste or Delete changes anything.
  const remember = (mode: TransferMode, targets: Entry[]) => {
    if (!host || targets.length === 0) return;
    setClipboard({ mode, refs: targets.map((t) => t.ref) });
    setNotice({
      text: `${plural(targets.length, "item", "items")} ${mode === "move" ? "cut" : "copied"}. Open a folder, then Paste.`,
      tone: "done",
    });
  };
  const paste = (into: EntryRef | null) => {
    if (!host || !clipboard || !into) return;
    const { mode, refs } = clipboard;
    attempt(
      () => host.transfer(refs, into, mode),
      mode === "move" ? "The move failed." : "The copy failed.",
    );
  };
  const deleteEntries = (targets: Entry[]) => {
    if (!host || targets.length === 0) return;
    attempt(() => host.deleteItems(targets.map((t) => t.ref)), "Couldn't delete those items.");
  };
  // Collect: the items of a search or a selection into one new folder. The dialog asks
  // what to call it, where it goes and whether to copy or move; the main process then
  // lists what will happen and asks once more before it makes anything.
  // Scripts: a folder with a script attached holds that script's scene folders.
  const attachedTo = (ref: EntryRef) =>
    attachments.some((a) => a.folder.volumeId === ref.volumeId && a.folder.path === ref.path);
  const placeLabel = (ref: EntryRef) =>
    [
      volumes.find((v) => v.id === ref.volumeId)?.name ?? "Drive",
      ...relPathSegments(ref.path),
    ].join(" › ");
  const refreshAttachments = () =>
    void queryClient.invalidateQueries({ queryKey: SCRIPT_ATTACHMENTS_KEY });
  /** A file that could be a shot: not a folder, and not a script. */
  const isShot = (entry: Entry) =>
    entry.kind !== "folder" && scriptFormatForName(entry.name) === null;
  // The selected files the header's sort button acts on; none selected means every loose file.
  const shotsSelected = selectedEntries.filter(isShot);
  /** "Sort into Scene Folders" for files in the open folder, when it has a script attached. */
  const sceneSortItems = (targets: Entry[]): MenuItem[] => {
    const files = targets.filter(isShot);
    if (!host || !dir || searching || files.length === 0 || !attachedTo(dir)) return [];
    return [
      {
        label:
          files.length === 1
            ? "Sort into Its Scene Folder…"
            : `Sort ${plural(files.length, "file", "files")} into Scene Folders…`,
        onSelect: () => setSceneSort({ parent: dir, refs: files.map((t) => t.ref) }),
      },
    ];
  };
  /** For a script file: make its scene folders. For a folder with a script: sort, or detach. */
  const scriptItems = (entry: Entry): MenuItem[] => {
    if (!host) return [];
    if (entry.kind !== "folder") {
      return scriptFormatForName(entry.name) === null
        ? []
        : [
            {
              label: "Make Scene Folders from This Script…",
              onSelect: () => setSceneScript(entry),
            },
          ];
    }
    if (!attachedTo(entry.ref)) return [];
    return [
      {
        label: "Sort Files into Scene Folders…",
        onSelect: () => setSceneSort({ parent: entry.ref, refs: null }),
      },
      {
        label: "Detach Script",
        onSelect: () =>
          attempt(async () => {
            await host.detachScript(entry.ref);
            refreshAttachments();
            setNotice({
              text: "The script is detached. The folders and files are as they were.",
              tone: "done",
            });
          }, "The script couldn't be detached."),
      },
    ];
  };
  // Indexing: Vault keeps track of a folder or drive only after the person switches it on
  // here. Folders inside an indexed one are covered by it and can't be switched separately.
  const setIndexing = (ref: EntryRef, action: IndexingAction, done: string) => {
    if (!host) return;
    attempt(async () => {
      queryClient.setQueryData(INDEXED_FOLDERS_KEY, await host.setIndexing(ref, action));
      setNotice({ text: done, tone: "done" });
    }, "Indexing couldn't be changed.");
  };
  /** The indexed folder the open folder is in, if any: shown as a chip in the header. */
  const dirIndex = host && dir && !searching ? coveringIndex(indexed, dir, true) : null;
  const controlContent = (action: ContentControl, done: string) => {
    if (!host) return;
    attempt(async () => {
      queryClient.setQueryData(CONTENT_STATUS_KEY, await host.contentControl(action));
      setNotice({ text: done, tone: "done" });
    }, "Content search couldn't be changed.");
  };
  const indexingItems = (ref: EntryRef, name: string): MenuItem[] => {
    if (!host) return [];
    // The page can't tell which system it is on; treating names as caseless is the safe reading.
    const cover = coveringIndex(indexed, ref, true);
    const own = cover !== null && cover.folder.path.length === ref.path.length ? cover : null;
    let children: MenuItem[];
    if (own) {
      children = [
        { label: indexSummary(own), disabled: true },
        { label: "", separator: true },
        own.state === "on"
          ? {
              label: "Pause Indexing",
              onSelect: () => setIndexing(ref, "paused", `Indexing is paused for “${name}”.`),
            }
          : {
              label: "Resume Indexing",
              onSelect: () => setIndexing(ref, "on", `Indexing “${name}” again.`),
            },
        {
          label: "Stop Indexing",
          onSelect: () =>
            setIndexing(
              ref,
              "off",
              `Indexing is off for “${name}”. The folder and its files are as they were.`,
            ),
        },
      ];
    } else if (cover) {
      children = [{ label: `Indexed as part of “${cover.name}”`, disabled: true }];
    } else {
      children = [
        {
          label: ref.path === "" ? "Index This Drive" : "Index This Folder",
          onSelect: () =>
            setIndexing(
              ref,
              "on",
              `Indexing “${name}” and everything in it. Nothing else on this computer is indexed.`,
            ),
        },
      ];
    }
    if (contentSearch && cover) {
      const sent =
        contentSearch.ready + contentSearch.working + contentSearch.waiting + contentSearch.failed >
        0;
      children.push(
        { label: "", separator: true },
        {
          label: "Send Clips for Content Search…",
          onSelect: () => setContentFolder({ ref, name }),
        },
      );
      if (sent) children.push({ label: contentSummary(contentSearch), disabled: true });
      if (contentSearch.note) children.push({ label: contentSearch.note, disabled: true });
      if (contentSearch.waiting > 0 || contentSearch.paused) {
        children.push(
          contentSearch.paused
            ? {
                label: "Resume Sending",
                onSelect: () => controlContent("resume", "Sending clips again."),
              }
            : {
                label: "Pause Sending",
                onSelect: () =>
                  controlContent("pause", "Sending is paused. Clips already sent stay searchable."),
              },
        );
      }
      if (contentSearch.failed > 0) {
        children.push({
          label: "Try Failed Clips Again",
          onSelect: () => controlContent("retry", "Trying the failed clips again."),
        });
      }
    }
    return [{ label: "Indexing", children }];
  };
  const startCollect = (targets: Entry[]) => {
    if (host && dir && targets.length > 0) setCollecting(targets);
  };
  const collectItems = (targets: Entry[]): MenuItem[] =>
    host && dir
      ? [
          {
            label:
              targets.length === 1
                ? "Collect into a New Folder…"
                : `Collect ${plural(targets.length, "item", "items")} into a New Folder…`,
            onSelect: () => startCollect(targets),
          },
        ]
      : [];
  /** Cut, Copy, Paste (into a folder) and Delete, for the right-click menus. */
  const editItems = (targets: Entry[], pasteInto: Entry | null): MenuItem[] => {
    if (!host) return [];
    const items: MenuItem[] = [
      { label: "Cut", onSelect: () => remember("move", targets) },
      { label: "Copy", onSelect: () => remember("copy", targets) },
    ];
    if (pasteInto && clipboard) {
      items.push({
        label: `Paste into “${pasteInto.name}”`,
        onSelect: () => paste(pasteInto.ref),
      });
    }
    items.push({ label: "Delete", onSelect: () => deleteEntries(targets) });
    return items;
  };

  const menuLine: MenuItem = { label: "", separator: true };
  /** Menu groups with a line between each, leaving out empty ones. */
  const joinGroups = (groups: MenuItem[][]): MenuItem[] =>
    groups
      .filter((group) => group.length > 0)
      .flatMap((group, i) => (i === 0 ? group : [menuLine, ...group]));

  /** The right-click items when several items are selected. */
  const groupMenuItems = (targets: Entry[]): MenuItem[] => {
    const count = plural(targets.length, "item", "items");
    const files = targets.filter((t) => t.kind !== "folder" && !isProgramName(t.name));
    const folderRel = parentRelPath(targets[0]?.ref.path ?? "");
    // A zip is made beside its items, so they have to be in one folder (search results may not be).
    const sameFolder = targets.every((t) => parentRelPath(t.ref.path) === folderRel);
    const opening: MenuItem[] =
      host && files.length > 0 && files.length <= MAX_OPEN_AT_ONCE
        ? [
            {
              label: `Open ${plural(files.length, "file", "files")}`,
              onSelect: () => openMany(files),
            },
          ]
        : [];
    const renaming: MenuItem[] = [
      { label: `Batch Rename ${count}…`, onSelect: () => startRename(targets) },
    ];
    const making: MenuItem[] =
      host && sameFolder
        ? [
            {
              label: `Compress ${count} to “${zipNameFor(
                targets.map((t) => ({ name: t.name, isFolder: t.kind === "folder" })),
                relPathSegments(folderRel).at(-1) ?? "",
              )}”`,
              onSelect: () => compress(targets.map((t) => t.ref)),
            },
          ]
        : [];
    return joinGroups([
      opening,
      editItems(targets, null),
      renaming,
      [...collectItems(targets), ...sceneSortItems(targets), ...making],
    ]);
  };

  /**
   * The right-click items for an entry. `apps` is the "Open with" list, or null
   * while it's still being looked up. The labels are the plan: "Compress to
   * “X.zip”" says what will be made and where.
   */
  const entryMenuItems = (entry: Entry, apps: OpenWithApp[] | null): MenuItem[] => {
    const line = menuLine;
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
    const renaming: MenuItem[] = [{ label: "Rename…", onSelect: () => startRename([entry]) }];
    return joinGroups([
      opening,
      editItems([entry], isFolder ? entry : null),
      renaming,
      [...collectItems([entry]), ...sceneSortItems([entry]), ...making],
      scriptItems(entry),
      isFolder ? indexingItems(entry.ref, entry.name) : [],
      pinning,
      finding,
    ]);
  };

  // Right-click on an item in the Files area. On part of a selection it acts on the whole
  // selection; on anything else it selects that item first. "Open with" fills in once the apps are known.
  const entryMenu = (entry: Entry, x: number, y: number) => {
    const inSelection = selectedSet.has(entry.ref.path);
    const targets = inSelection ? selectedEntries : [entry];
    if (!inSelection) {
      setSelection(
        selectItem(EMPTY_SELECTION, order, entry.ref.path, { toggle: false, range: false }),
      );
    }
    const token = ++menuToken.current;
    if (targets.length > 1) {
      const items = groupMenuItems(targets);
      if (items.length > 0) setMenu({ x, y, items });
      return;
    }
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

  // Right-click on a folder in the tree under a drive or a favorite.
  const folderMenu = (volumeId: string, path: string, name: string, x: number, y: number) => {
    menuToken.current += 1;
    const ref: EntryRef = { sourceId: source.id, volumeId, path };
    const pinned = isFavorite(allFavorites, ref);
    setMenu({
      x,
      y,
      items: joinGroups([
        [{ label: "Open", onSelect: () => go({ volumeId, path }) }],
        [
          pinned
            ? {
                label: "Remove from Favorites",
                onSelect: () => saveFavorites(removeFavorite(allFavorites, ref)),
              }
            : {
                label: "Pin to Favorites",
                onSelect: () => saveFavorites(addFavorite(allFavorites, { ref, name })),
              },
        ],
        indexingItems(ref, name),
        host && clipboard ? [{ label: `Paste into “${name}”`, onSelect: () => paste(ref) }] : [],
        host ? [{ label: host.revealLabel, onSelect: () => reveal(ref) }] : [],
      ]),
    });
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
        clearAll();
        browser.back();
        return;
      case "go.forward":
        clearAll();
        browser.forward();
        return;
      case "go.up":
        if (location && location.path !== "") {
          go({ volumeId: location.volumeId, path: parentRelPath(location.path) });
        }
        return;
      case "view.refresh":
        refreshFolders();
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
        if (selectedEntries.length > 1) openMany(selectedEntries);
        else if (selected) open(selected);
        return;
      case "file.compress": {
        const first = selectedEntries[0];
        const sameFolder = selectedEntries.every(
          (e) => parentRelPath(e.ref.path) === parentRelPath(first?.ref.path ?? ""),
        );
        if (first && sameFolder) compress(selectedEntries.map((e) => e.ref));
        return;
      }
      case "file.cut":
        remember("move", selectedEntries);
        return;
      case "file.copy":
        remember("copy", selectedEntries);
        return;
      case "file.paste":
        paste(dir);
        return;
      case "file.delete":
        deleteEntries(selectedEntries);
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

  // Ctrl+F (Cmd+F on a Mac) goes to the search box.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "f"
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Delete, and Ctrl+X / Ctrl+C / Ctrl+V (Cmd on a Mac) on the selected files. Left alone
  // while typing, while text is selected (so copying text still works) and while a dialog
  // or menu is open.
  const onFileKey = useRef<(event: KeyboardEvent) => void>(() => {});
  onFileKey.current = (event) => {
    if (!host || renaming || collecting || contentFolder || sceneScript || sceneSort || menu)
      return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
    ) {
      return;
    }
    if (event.key === "Delete" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (selectedEntries.length > 0) {
        event.preventDefault();
        deleteEntries(selectedEntries);
      }
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "v") {
      if (clipboard && dir) {
        event.preventDefault();
        paste(dir);
      }
      return;
    }
    if ((key === "c" || key === "x") && selectedEntries.length > 0) {
      if ((window.getSelection()?.toString() ?? "") !== "") return;
      event.preventDefault();
      remember(key === "x" ? "move" : "copy", selectedEntries);
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onFileKey.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // How the running copy, move or delete is going. A finished move empties the clipboard
  // (the items are no longer where they were); a finished job closes its card after a while,
  // one that went wrong stays until it is closed.
  useEffect(
    () =>
      host?.onTransferProgress((p) => {
        if (p.phase === "cancelled" && p.message === "") {
          setTransfer(null); // the person said no in the dialog
          return;
        }
        setTransfer(p);
        if (p.kind === "move" && p.phase === "done") {
          setClipboard((c) => (c?.mode === "move" ? null : c));
        }
      }),
    [host],
  );
  const transferPhase = transfer?.phase;
  useEffect(() => {
    if (transferPhase !== "done" && transferPhase !== "cancelled") return;
    const timer = window.setTimeout(() => setTransfer(null), 8_000);
    return () => window.clearTimeout(timer);
  }, [transferPhase, transfer?.id]);

  // Progress and results of zips and copies; folders are read again when something changed.
  useEffect(
    () =>
      host?.onNotice((n) => {
        setNotice({ text: n.text, tone: n.tone });
        if (n.refresh) refreshFolders();
      }),
    [host, refreshFolders],
  );

  // Tell the menu what's on screen, so items grey out and tick. The key is the
  // state serialised: it changes exactly when something the menu shows changes.
  const menuKey = JSON.stringify({
    canBack: browser.canBack,
    canForward: browser.canForward,
    canUp: location !== null && location.path !== "",
    hasFolder: dir !== null,
    hasSelection: selectedEntries.length > 0,
    canPaste: clipboard !== null && dir !== null,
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
  const summary = searching
    ? searchQuery.isSuccess
      ? [
          `${plural(entries.length, "match", "matches")} in “${title ?? ""}” and the folders inside it`,
          searchQuery.data.truncated
            ? "the search stopped early, so type more of the name to narrow it"
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Searching…"
    : [
        plural(total, "item", "items"),
        entries.length < total ? `showing ${entries.length.toLocaleString("en-US")}` : null,
        skipped > 0 ? `${plural(skipped, "item", "items")} couldn't be read` : null,
      ]
        .filter(Boolean)
        .join(" · ");
  const resultsReady = searching ? searchQuery.isSuccess : listing.isSuccess;

  const nearEnd = () => {
    if (searching) return;
    if (listing.hasNextPage && !listing.isFetchingNextPage) void listing.fetchNextPage();
  };

  const grid = (
    <EntryGrid
      source={source}
      entries={entries}
      selectedPaths={selectedSet}
      focusPath={selection.focus}
      showLocation={searching}
      sizeStep={sizeStep}
      onSizeStep={changeStep}
      onSelect={select}
      onOpen={open}
      onMenu={entryMenu}
      onBackground={clearSelection}
      onSelectAll={() => setSelection((current) => selectAll(current, order))}
      onRename={() => startRename(selectedEntries)}
      onNearEnd={nearEnd}
      onDragOut={
        host
          ? (entry) =>
              host.startDrag(
                selectedSet.has(entry.ref.path) && selectedEntries.length > 1
                  ? selectedEntries.map((e) => e.ref)
                  : [entry.ref],
              )
          : undefined
      }
    />
  );

  let content: ReactNode;
  if (!location) {
    content = <Message>Choose a drive on the left to see what's on it.</Message>;
  } else if (!volume) {
    content = (
      <Message>
        {volumesQuery.isPending ? "Looking for drives…" : "This drive is no longer connected."}
      </Message>
    );
  } else if (searching) {
    content = searchQuery.isPending ? (
      <Message>Searching…</Message>
    ) : searchQuery.isError ? (
      <Message>{describeError(searchQuery.error)}</Message>
    ) : entries.length === 0 ? (
      <Message>
        Nothing in “{title}” has a name matching “{searchTerm}”.
      </Message>
    ) : (
      grid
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
    content = grid;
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
          source={source}
          volumes={volumes}
          volumesState={volumesState}
          location={location}
          showHidden={showHidden}
          onOpenFolder={(volumeId, path) => go({ volumeId, path })}
          onFolderMenu={folderMenu}
          favorites={allFavorites.filter((f) => f.ref.sourceId === source.id)}
          onOpenFavorite={openFavorite}
          onFavoriteMenu={favoriteMenu}
        />
      ),
    },
    preview: {
      icon: icon(Eye),
      tone: "card",
      content: <PreviewPanel source={source} entries={selectedEntries} />,
    },
    details: {
      icon: icon(Info),
      tone: "card",
      content:
        selectedEntries.length > 1 ? (
          <SelectionSummary entries={selectedEntries} />
        ) : (
          <DetailsPanel source={source} entry={selected} volume={volume} />
        ),
    },
  };

  return (
    <>
      {menu && <ContextMenu menu={menu} onClose={closeMenu} />}
      {renaming && (
        <BatchRenameDialog
          source={source}
          entries={renaming}
          onClose={() => setRenaming(null)}
          onDone={(renamedPaths) => {
            setRenaming(null);
            // Once the folder is read again, the renamed items are selected under their new names.
            pendingSelect.current = renamedPaths;
            window.setTimeout(() => {
              pendingSelect.current = null;
            }, 4_000);
            refreshFolders();
          }}
        />
      )}
      {contentFolder && host && (
        <ContentSendDialog
          host={host}
          folder={contentFolder.ref}
          name={contentFolder.name}
          onClose={() => setContentFolder(null)}
          onSent={(queued) => {
            setContentFolder(null);
            void queryClient.invalidateQueries({ queryKey: CONTENT_STATUS_KEY });
            setNotice({
              text: `Sending ${plural(queued, "clip", "clips")} for content search. You can keep working.`,
              tone: "done",
            });
          }}
        />
      )}
      {collecting && host && dir && volume && (
        <CollectDialog
          entries={collecting}
          defaultName={searching ? collectNameFrom(searchTerm) : "Collected"}
          defaultParent={{
            ref: dir,
            label: [volume.name, ...relPathSegments(dir.path)].join(" › "),
          }}
          chooseFolder={() => host.chooseFolder()}
          onClose={() => setCollecting(null)}
          onCollect={(parent, name, mode) => {
            const refs = collecting.map((entry) => entry.ref);
            setCollecting(null);
            attempt(
              async () => {
                await host.collect(refs, parent, name, mode);
              },
              mode === "move" ? "The move failed." : "The copy failed.",
            );
          }}
        />
      )}
      {sceneScript && host && (
        <SceneFoldersDialog
          scriptName={sceneScript.name}
          defaultParent={{
            ref: { ...sceneScript.ref, path: parentRelPath(sceneScript.ref.path) },
            label: placeLabel({ ...sceneScript.ref, path: parentRelPath(sceneScript.ref.path) }),
          }}
          chooseFolder={() => host.chooseFolder()}
          plan={(parent, template) => host.planSceneFolders(sceneScript.ref, parent, template)}
          apply={(template, plan) => host.applySceneFolders(sceneScript.ref, template, plan)}
          onClose={() => setSceneScript(null)}
          onDone={() => {
            setSceneScript(null);
            refreshAttachments();
            refreshFolders();
          }}
        />
      )}
      {sceneSort && host && (
        <SceneSortDialog
          parentLabel={placeLabel(sceneSort.parent)}
          plan={() => host.planSceneSort(sceneSort.parent, sceneSort.refs)}
          apply={(moves) => host.applySceneSort(sceneSort.parent, moves)}
          onClose={() => setSceneSort(null)}
          onDone={() => {
            setSceneSort(null);
            refreshFolders();
          }}
        />
      )}
      <AppShell
        layout={layout}
        onLayout={setLayout}
        panels={panels}
        topBar={
          <TopBar
            canBack={browser.canBack}
            canForward={browser.canForward}
            onBack={() => {
              clearAll();
              browser.back();
            }}
            onForward={() => {
              clearAll();
              browser.forward();
            }}
            search={{
              value: searchText,
              onChange: setSearchText,
              enabled: dir !== null,
              inputRef: searchInputRef,
            }}
            canBatchRename={selectedEntries.length > 0}
            onBatchRename={() => startRename(selectedEntries)}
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
                {searching ? `Search: “${searchTerm}”` : (title ?? "Files")}
              </h1>
              <div className="truncate text-xs text-muted-foreground">
                {searching || listing.isSuccess ? summary : " "}
              </div>
            </div>
            {host && searching && searchQuery.isSuccess && entries.length > 0 && (
              <button
                type="button"
                data-collect-open
                onClick={() => startCollect(selectedEntries.length > 0 ? selectedEntries : entries)}
                title="Copy or move these into one new folder, in a place you choose"
                className="inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] hover:bg-accent"
              >
                <FolderPlus size={14} aria-hidden="true" />
                {selectedEntries.length > 0
                  ? `Collect ${plural(selectedEntries.length, "selected item", "selected items")}…`
                  : `Collect all ${plural(entries.length, "match", "matches")}…`}
              </button>
            )}
            {dirIndex && (
              <span
                data-indexed-chip
                title={`Indexing is ${dirIndex.state === "paused" ? "paused" : "on"} for “${dirIndex.name}”. ${indexSummary(dirIndex)}`}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-button border border-border px-2.5 text-[12px] text-muted-foreground"
              >
                <ScanSearch size={14} aria-hidden="true" />
                {dirIndex.scanning
                  ? "Indexing…"
                  : dirIndex.state === "paused"
                    ? "Indexing paused"
                    : "Indexed"}
              </span>
            )}
            {host && dir && !searching && attachedTo(dir) && (
              <button
                type="button"
                data-scene-sort-open
                onClick={() => {
                  setSceneSort({
                    parent: dir,
                    refs: shotsSelected.length > 0 ? shotsSelected.map((entry) => entry.ref) : null,
                  });
                }}
                title="A script is attached to this folder. See which scene folder each file would go into."
                className="inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] hover:bg-accent"
              >
                <Clapperboard size={14} aria-hidden="true" />
                {shotsSelected.length > 0
                  ? `Sort ${plural(shotsSelected.length, "selected file", "selected files")}…`
                  : "Sort into scene folders…"}
              </button>
            )}
            <div className="flex items-center gap-3" title={SIZE_HINT}>
              <ThumbSizeSlider step={sizeStep} onChange={changeStep} />
              <PanelToggles isShown={shown} onToggle={togglePanelFor} />
            </div>
          </div>
          {content}
          {resultsReady && (
            <div
              aria-live="polite"
              className="flex items-center gap-3 border-t border-card-border px-[18px] py-2 text-xs text-muted-foreground max-[560px]:px-3"
            >
              <span className="truncate">
                {selectedEntries.length > 0
                  ? `${selectedEntries.length.toLocaleString("en-US")} of ${plural(searching ? entries.length : total, "item", "items")} selected`
                  : plural(searching ? entries.length : total, "item", "items")}
                {clipboard
                  ? ` · ${plural(clipboard.refs.length, "item", "items")} ${clipboard.mode === "move" ? "cut" : "copied"}, ready to paste`
                  : ""}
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
          {host && transfer && (
            <TransferPanel
              progress={transfer}
              onControl={(action) => host.controlTransfer(transfer.id, action)}
              onDismiss={() => setTransfer(null)}
            />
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
