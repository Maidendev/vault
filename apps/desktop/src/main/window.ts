import { BrowserWindow } from "electron";
import { APP_ENTRY_URL } from "./security";

interface WindowOptions {
  preloadPath: string;
  /** The Vite dev server, in development. */
  devUrl: string | null;
}

export function createMainWindow({ preloadPath, devUrl }: WindowOptions): BrowserWindow {
  const win = new BrowserWindow({
    title: "Maiden Vault",
    width: 1440,
    height: 900,
    // Small enough to squeeze the Files area down to a single column of items.
    minWidth: 340,
    minHeight: 320,
    // --background from tokens.css, so there's no white flash before the first paint.
    backgroundColor: "#13161b",
    show: false,
    // The menu bar (File, Edit, View, Go, Window, Help) always shows.
    autoHideMenuBar: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  win.once("ready-to-show", () => win.show());
  void win.loadURL(devUrl ?? APP_ENTRY_URL);
  return win;
}
