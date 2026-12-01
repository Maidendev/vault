import { IPC_CHANNELS } from "@maiden-vault/core";
import { BrowserWindow, app } from "electron";
import path from "node:path";
import { FavoritesFileStore } from "./favorites";
import { registerIpc } from "./ipc";
import {
  denyAllPermissions,
  installAppProtocol,
  installDevCsp,
  isAppUrl,
  lockDown,
  registerSchemes,
  resolveDevUrl,
} from "./security";
import { runSmoke, smokeOutDir } from "./smoke";
import { createVolumeService } from "./volumes";
import { createMainWindow } from "./window";

// Maiden Vault's main process: the "local agent" (docs/plan/ARCHITECTURE.md).
// Today it lists drives and folders; the catalog, media, XMP, journal and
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

function openMainWindow(): void {
  mainWindow = createMainWindow({ preloadPath, devUrl });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  if (smokeOut) runSmoke(mainWindow, smokeOut);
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
    denyAllPermissions();

    const volumes = createVolumeService();
    const favorites = new FavoritesFileStore(path.join(app.getPath("userData"), "favorites.json"));
    registerIpc({ volumes, favorites, isAppUrl: (url) => isAppUrl(url, devUrl) });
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
