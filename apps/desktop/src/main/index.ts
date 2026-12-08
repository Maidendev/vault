import { IPC_CHANNELS, buildMediaUrl } from "@maiden-vault/core";
import { BrowserWindow, app, dialog, nativeImage, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { FavoritesFileStore } from "./favorites";
import { registerIpc } from "./ipc";
import { createPlaybackService } from "./media/playback";
import { installMediaProtocol } from "./media/protocol";
import { createThumbnailService } from "./media/thumbnails";
import { installMenu } from "./menu";
import { createFileOps } from "./ops";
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
import { runSmoke, smokeOutDir } from "./smoke";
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

    const ops = createFileOps({
      platform: process.platform,
      volumes,
      journal: new Journal(path.join(app.getPath("userData"), "journal.jsonl")),
      confirm: async ({ message, detail, accept, danger }) => {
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
    registerIpc({
      volumes,
      favorites,
      menu,
      ops,
      playback,
      dragIcon,
      isAppUrl: (url) => isAppUrl(url, devUrl),
    });
    services = { volumes, updates };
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
