import { BrowserWindow, screen } from "electron";
import { APP_ENTRY_URL } from "./security";
import {
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  isOnScreen,
  loadWindowState,
  saveWindowState,
} from "./window-state";

interface WindowOptions {
  preloadPath: string;
  /** The Vite dev server, in development. */
  devUrl: string | null;
  /** Where the window's place is remembered between runs; null remembers nothing. */
  stateFile: string | null;
}

const DEFAULT_WIDTH = 1440;
const DEFAULT_HEIGHT = 900;

export function createMainWindow({ preloadPath, devUrl, stateFile }: WindowOptions): BrowserWindow {
  // Open where it was left, unless that place is no longer on a connected screen.
  const saved = stateFile ? loadWindowState(stateFile) : null;
  const place =
    saved &&
    isOnScreen(
      saved,
      screen.getAllDisplays().map((d) => d.workArea),
    )
      ? saved
      : null;

  const win = new BrowserWindow({
    title: "Maiden Vault",
    width: place?.width ?? DEFAULT_WIDTH,
    height: place?.height ?? DEFAULT_HEIGHT,
    ...(place ? { x: place.x, y: place.y } : {}),
    // Small enough to squeeze the Files area down to a single column of items.
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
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
  if (place?.maximized) win.maximize();

  if (stateFile) {
    // The size and place it has when restored, so un-maximizing goes back to them.
    const save = () => {
      if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
      const { x, y, width, height } = win.getNormalBounds();
      saveWindowState(stateFile, { x, y, width, height, maximized: win.isMaximized() });
    };
    // Dragging an edge fires dozens of events a second; write once it settles.
    let timer: NodeJS.Timeout | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 400);
    };
    win.on("resize", soon);
    win.on("move", soon);
    win.on("maximize", soon);
    win.on("unmaximize", soon);
    win.on("close", () => {
      clearTimeout(timer);
      save();
    });
  }

  win.once("ready-to-show", () => win.show());
  void win.loadURL(devUrl ?? APP_ENTRY_URL);
  return win;
}
