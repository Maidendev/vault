import { IPC_CHANNELS, SourceError, buildMediaUrl } from "@maiden-vault/core";
import { BrowserWindow, app, dialog, nativeImage, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { FavoritesFileStore } from "./favorites";
import { openCatalog, type Catalog } from "./catalog";
import { createAuditLog } from "./content/audit";
import { inspectClip, makeContentCopy } from "./content/ffmpeg";
import { builtInKey } from "./content/key";
import { createContentService } from "./content/service";
import { openContentStore, type ContentStore } from "./content/store";
import { createTwelveLabs } from "./content/twelvelabs";
import { resolveRealInVolume } from "./fs/list";
import { registerIpc } from "./ipc";
import { createPlaybackService } from "./media/playback";
import { installMediaProtocol } from "./media/protocol";
import { createThumbnailService } from "./media/thumbnails";
import { installMenu } from "./menu";
import { createFileOps, type FileOps } from "./ops";
import { Journal } from "./ops/journal";
import {
  installAppProtocol,
  installDevCsp,
  isAppUrl,
  lockDown,
  registerSchemes,
  resolveDevUrl,
  restrictPermissions,
} from "./security";
import { runSmoke, smokeOutDir, smokeTwelveLabs } from "./smoke";
import { createUpdateService } from "./updater";
import { createVolumeService } from "./volumes";
import { createMainWindow } from "./window";

// Maiden Vault's main process: the "local agent" (docs/plan/ARCHITECTURE.md).
// Today it lists drives and folders, serves thumbnails and playable files to
// the page, and owns the menu bar; the catalog, ffmpeg, XMP, journal and
// bridges arrive phase by phase.

app.setName("Maiden Vault");
registerSchemes();

const devUrl = resolveDevUrl();
// The self-check keeps its own data folder, so it never touches real favorites.
const smokeOut = smokeOutDir();
if (smokeOut) app.setPath("userData", path.join(smokeOut, "userData"));
const preloadPath = path.join(__dirname, "../preload/index.cjs");
const rendererDir = path.join(__dirname, "../renderer");

let mainWindow: BrowserWindow | null = null;

/** Set once the app is ready; the self-check uses them to drive the real services. */
let services: Parameters<typeof runSmoke>[2] | null = null;

function openMainWindow(): void {
  mainWindow = createMainWindow({
    preloadPath,
    devUrl,
    // The self-check resizes the window on purpose; never remember that.
    stateFile: smokeOut ? null : path.join(app.getPath("userData"), "window-state.json"),
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  if (smokeOut && services) runSmoke(mainWindow, smokeOut, services);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.on("web-contents-created", (_event, contents) => lockDown(contents, devUrl));

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  void app.whenReady().then(() => {
    installAppProtocol(rendererDir);
    if (devUrl) installDevCsp(devUrl);
    restrictPermissions(devUrl);

    const volumes = createVolumeService();
    const favorites = new FavoritesFileStore(path.join(app.getPath("userData"), "favorites.json"));
    const thumbnails = createThumbnailService(path.join(app.getPath("userData"), "thumbs"));
    const playback = createPlaybackService(path.join(app.getPath("userData"), "proxies"), (id) =>
      buildMediaUrl({ kind: "proxy", id }),
    );
    installMediaProtocol({ volumes, thumbnails, playback });
    void thumbnails.prune();
    void playback.prune();
    app.on("before-quit", () => playback.stop());

    // The catalog is a cache: if it can't be opened, indexing still works, without it.
    let catalog: Catalog | null = null;
    try {
      catalog = openCatalog(path.join(app.getPath("userData"), "catalog.db"));
    } catch (e) {
      console.warn("The catalog couldn't be opened:", e instanceof Error ? e.message : e);
    }
    app.on("will-quit", () => catalog?.close());

    // Content search (Twelve Labs). On only in a copy built with the key. The self-check
    // never uses the key or the network: it talks to a pretend Twelve Labs with canned
    // answers. The record of what was sent is not a cache: if it can't be opened it is
    // left alone and content search stays off.
    const pretend = smokeOut ? smokeTwelveLabs() : null;
    const smokeConfirms: string[] = [];
    const contentKey = pretend ? "self-check" : builtInKey();
    let contentStore: ContentStore | null = null;
    if (contentKey !== null && catalog !== null) {
      try {
        contentStore = openContentStore(path.join(app.getPath("userData"), "content.db"));
      } catch (e) {
        console.warn("Content search is off:", e instanceof Error ? e.message : e);
      }
    }
    const content = createContentService({
      platform: process.platform,
      api:
        contentKey !== null && contentStore !== null
          ? createTwelveLabs({
              key: contentKey,
              audit: createAuditLog(path.join(app.getPath("userData"), "ai-audit.jsonl")),
              ...(pretend ? { fetch: pretend.fetch } : {}),
            })
          : null,
      store: contentStore,
      catalog,
      resolve: async (ref) => {
        await volumes.list();
        const volume = volumes.find(ref.volumeId);
        if (!volume) throw new SourceError("offline", "This drive is no longer connected");
        return { abs: await resolveRealInVolume(volume.mountPath, ref.path) };
      },
      indexed: () => ops.listIndexedFolders(),
      inspect: inspectClip,
      makeCopy: makeContentCopy,
      tempDir: path.join(app.getPath("userData"), "content-tmp"),
      ...(pretend ? { pollMs: 200 } : {}),
    });
    app.on("before-quit", () => content.stop());
    app.on("will-quit", () => contentStore?.close());

    const ops: FileOps = createFileOps({
      platform: process.platform,
      volumes,
      catalog,
      content,
      journal: new Journal(path.join(app.getPath("userData"), "journal.jsonl")),
      scriptsFile: path.join(app.getPath("userData"), "scripts.json"),
      indexFile: path.join(app.getPath("userData"), "indexed.json"),
      confirm: async ({ message, detail, accept, danger }) => {
        if (pretend) {
          // The self-check can't press a button in a system box: it notes the question and agrees.
          smokeConfirms.push(message);
          return true;
        }
        const options = {
          type: (danger ? "warning" : "question") as "warning" | "question",
          message,
          detail,
          buttons: [accept, "Cancel"],
          // Deleting defaults to Cancel, so a stray Enter never confirms it.
          defaultId: danger ? 1 : 0,
          cancelId: 1,
          noLink: true,
        };
        const win = mainWindow;
        const { response } = await (win
          ? dialog.showMessageBox(win, options)
          : dialog.showMessageBox(options));
        return response === 0;
      },
      trash: (absPath) => shell.trashItem(absPath),
      openDefault: (absPath) => shell.openPath(absPath),
      chooseMacApp: async () => {
        const options = {
          title: "Choose a program",
          defaultPath: "/Applications",
          properties: ["openFile" as const],
          filters: [{ name: "Applications", extensions: ["app"] }],
        };
        const win = mainWindow;
        const chosen = await (win
          ? dialog.showOpenDialog(win, options)
          : dialog.showOpenDialog(options));
        return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
      },
      notify: (notice) => {
        const win = mainWindow;
        if (win && !win.isDestroyed()) win.webContents.send(IPC_CHANNELS.notice, notice);
      },
      progress: (progress) => {
        const win = mainWindow;
        if (win && !win.isDestroyed())
          win.webContents.send(IPC_CHANNELS.transferProgress, progress);
      },
    });

    /** Under the pointer while dragging files out: the file's own picture if it has one, else its icon. */
    const dragIcon = async (absPath: string) => {
      try {
        const stats = await fs.stat(absPath);
        const thumb = await thumbnails.get({
          absPath,
          name: path.basename(absPath),
          size: "small",
          fingerprint: `${stats.size}:${Math.round(stats.mtimeMs)}`,
        });
        if (thumb) return nativeImage.createFromBuffer(thumb.data).resize({ height: 72 });
      } catch {
        // No picture for it; the file-type icon will do.
      }
      return app.getFileIcon(absPath);
    };

    const updates = createUpdateService();
    const menu = installMenu({
      getWindow: () => mainWindow,
      volumes,
      updates,
      undoLast: () =>
        ops.undoLast().catch((e: unknown) => {
          const text = e instanceof Error ? e.message : "The last change couldn't be undone.";
          mainWindow?.webContents.send(IPC_CHANNELS.notice, {
            text,
            tone: "error",
            refresh: false,
          });
        }),
    });
    // Pick up where indexing left off: only the folders the person switched it on for.
    void ops.resumeIndexing();
    void content.resume();
    registerIpc({
      volumes,
      favorites,
      menu,
      ops,
      content,
      playback,
      dragIcon,
      isAppUrl: (url) => isAppUrl(url, devUrl),
      chooseFolder: async () => {
        const options = {
          title: "Choose where the new folder goes",
          buttonLabel: "Choose",
          properties: ["openDirectory" as const, "createDirectory" as const],
        };
        const win = mainWindow;
        const chosen = await (win
          ? dialog.showOpenDialog(win, options)
          : dialog.showOpenDialog(options));
        return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
      },
    });
    services = {
      volumes,
      updates,
      content: { calls: pretend?.calls ?? [], confirms: smokeConfirms },
    };
    volumes.onChange(() => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send(IPC_CHANNELS.volumesChanged);
      }
    });
    volumes.start();
    app.on("before-quit", () => volumes.stop());

    openMainWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) openMainWindow();
    });
  });
}
