import {
  DEFAULT_MENU_STATE,
  IPC_CHANNELS,
  type MenuCommand,
  type MenuState,
  type SimpleMenuCommand,
} from "@maiden-vault/core";
import { Menu, app, dialog, type BrowserWindow, type MenuItemConstructorOptions } from "electron";
import { locateAbsolutePath } from "./fs/locate";
import { presentUpdateResult, type UpdateService } from "./updater";
import type { VolumeService } from "./volumes";

// The menu bar. Choosing an item (or pressing its shortcut) sends a command to
// the page, which owns what's open and selected; the page reports that state
// back so items grey out and tick correctly. File ▸ Open Folder and the Help
// items are handled here because they need the system's dialogs.

interface MenuDeps {
  getWindow: () => BrowserWindow | null;
  volumes: VolumeService;
  updates: UpdateService;
  /** File ▸ Undo Last File Change. Asks the person first. */
  undoLast: () => Promise<unknown>;
}

export interface MenuController {
  /** Tell the menu what's on screen. Rebuilds the menu only when something changed. */
  setState(state: MenuState): void;
}

const MENU_REBUILD_GAP_MS = 100;
const MAC = process.platform === "darwin";
const REVEAL_LABEL = MAC ? "Reveal in Finder" : "Show in File Explorer";

export function installMenu(deps: MenuDeps): MenuController {
  let state: MenuState = DEFAULT_MENU_STATE;
  let signature = JSON.stringify(state);

  const send = (command: MenuCommand) => {
    const win = deps.getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(IPC_CHANNELS.menuCommand, command);
  };
  const run = (id: SimpleMenuCommand) => () => send({ id });

  async function openFolder(): Promise<void> {
    const win = deps.getWindow();
    const options = { title: "Open Folder", properties: ["openDirectory" as const] };
    const chosen = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const picked = chosen.filePaths[0];
    if (chosen.canceled || !picked) return;
    const place = locateAbsolutePath(await deps.volumes.list(), picked);
    if (!place) {
      const warning = {
        type: "warning" as const,
        title: "Open Folder",
        message: "Maiden Vault can't open that folder.",
        detail: "It isn't on a drive Maiden Vault can see.",
      };
      await (win ? dialog.showMessageBox(win, warning) : dialog.showMessageBox(warning));
      return;
    }
    send({ id: "openLocation", volumeId: place.volumeId, path: place.path });
  }

  async function checkForUpdates(): Promise<void> {
    await presentUpdateResult(await deps.updates.check(), deps.getWindow(), deps.updates);
  }

  async function about(): Promise<void> {
    const options = {
      type: "info" as const,
      title: "About Maiden Vault",
      message: "Maiden Vault",
      detail: `Version ${app.getVersion()}\n© Maiden Media Solutions Inc.`,
    };
    const win = deps.getWindow();
    await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
  }

  const separator: MenuItemConstructorOptions = { type: "separator" };

  function template(): MenuItemConstructorOptions[] {
    const s = state;
    const panel = (
      id: "locations" | "preview" | "details",
      label: string,
      accelerator: string,
    ): MenuItemConstructorOptions => ({
      label,
      type: "checkbox",
      checked: s.panels[id],
      accelerator,
      click: run(`panel.${id}.toggle`),
    });

    const file: MenuItemConstructorOptions = {
      label: "&File",
      submenu: [
        {
          label: "&Open Folder…",
          accelerator: "CommandOrControl+O",
          click: () => void openFolder(),
        },
        {
          // A folder opens in Vault; a file opens in its default app.
          label: "Open",
          enabled: s.hasSelection,
          click: run("file.open"),
        },
        separator,
        {
          label: "Compress to Zip",
          enabled: s.hasSelection,
          click: run("file.compress"),
        },
        separator,
        // Cut, Copy and Paste work on files here, not on text: the page handles the keys.
        { label: "Cut", enabled: s.hasSelection, click: run("file.cut") },
        { label: "Copy", enabled: s.hasSelection, click: run("file.copy") },
        { label: "Paste into This Folder", enabled: s.canPaste, click: run("file.paste") },
        {
          label: "Delete (Move to " + (MAC ? "Trash" : "Recycle Bin") + ")",
          enabled: s.hasSelection,
          click: run("file.delete"),
        },
        separator,
        {
          label: "Undo Last File Change",
          accelerator: "CommandOrControl+Alt+Z",
          click: () => void deps.undoLast(),
        },
        separator,
        {
          label: s.pinned ? "Remove Folder from Favorites" : "Pin Folder to Favorites",
          enabled: s.canPin,
          accelerator: "CommandOrControl+D",
          click: run("file.pin.toggle"),
        },
        {
          label: REVEAL_LABEL,
          enabled: s.hasFolder,
          accelerator: "CommandOrControl+Shift+E",
          click: run("file.reveal"),
        },
        {
          label: "Copy Path",
          enabled: s.hasFolder,
          accelerator: "CommandOrControl+Shift+C",
          click: run("file.copyPath"),
        },
        separator,
        { label: "Open in MaidenPlayer", enabled: false },
        ...(MAC ? [] : [separator, { role: "quit" as const, label: "E&xit" }]),
      ],
    };

    const view: MenuItemConstructorOptions = {
      label: "&View",
      submenu: [
        {
          label: "&Refresh",
          accelerator: "F5",
          enabled: s.hasFolder,
          click: run("view.refresh"),
        },
        {
          label: "Refresh (Ctrl+R)",
          accelerator: "CommandOrControl+R",
          visible: false,
          click: run("view.refresh"),
        },
        separator,
        {
          label: "&Larger Thumbnails",
          accelerator: "CommandOrControl+=",
          enabled: s.canLarger,
          click: run("view.thumbs.larger"),
        },
        {
          label: "Larger Thumbnails (Ctrl+Plus)",
          accelerator: "CommandOrControl+Plus",
          visible: false,
          click: run("view.thumbs.larger"),
        },
        {
          label: "&Smaller Thumbnails",
          accelerator: "CommandOrControl+-",
          enabled: s.canSmaller,
          click: run("view.thumbs.smaller"),
        },
        {
          label: "Thumbnails",
          type: "radio",
          checked: s.mode === "grid",
          accelerator: "CommandOrControl+Shift+1",
          click: run("view.mode.grid"),
        },
        {
          label: "File Names Only (List)",
          type: "radio",
          checked: s.mode === "list",
          accelerator: "CommandOrControl+Shift+2",
          click: run("view.mode.list"),
        },
        separator,
        {
          label: "Show &Hidden Files",
          type: "checkbox",
          checked: s.showHidden,
          accelerator: "CommandOrControl+Shift+H",
          click: run("view.hidden.toggle"),
        },
        separator,
        {
          label: "&Panels",
          submenu: [
            panel("locations", "&Locations", "CommandOrControl+1"),
            panel("preview", "&Preview", "CommandOrControl+2"),
            panel("details", "&Details", "CommandOrControl+3"),
            separator,
            { label: "Preview Below Files", click: run("layout.previewBelow") },
            { label: "Reset Layout", click: run("layout.reset") },
          ],
        },
        separator,
        { role: "togglefullscreen" },
        ...(app.isPackaged
          ? []
          : [separator, { role: "reload" as const }, { role: "toggleDevTools" as const }]),
      ],
    };

    const go: MenuItemConstructorOptions = {
      label: "&Go",
      submenu: [
        {
          label: "&Back",
          enabled: s.canBack,
          accelerator: MAC ? "Command+[" : "Alt+Left",
          click: run("go.back"),
        },
        {
          label: "&Forward",
          enabled: s.canForward,
          accelerator: MAC ? "Command+]" : "Alt+Right",
          click: run("go.forward"),
        },
        {
          label: "&Enclosing Folder",
          enabled: s.canUp,
          accelerator: MAC ? "Command+Up" : "Alt+Up",
          click: run("go.up"),
        },
      ],
    };

    const help: MenuItemConstructorOptions = {
      role: "help",
      label: "&Help",
      submenu: [
        { label: "Check for &Updates…", click: () => void checkForUpdates() },
        ...(MAC ? [] : [separator, { label: "&About Maiden Vault", click: () => void about() }]),
      ],
    };

    return [
      ...(MAC ? [{ role: "appMenu" as const }] : []),
      file,
      { role: "editMenu", label: "&Edit" },
      view,
      go,
      { role: "windowMenu", label: "&Window" },
      help,
    ];
  }

  const apply = () => Menu.setApplicationMenu(Menu.buildFromTemplate(template()));
  app.setAboutPanelOptions({
    applicationName: "Maiden Vault",
    applicationVersion: app.getVersion(),
    copyright: "© Maiden Media Solutions Inc.",
  });
  apply();

  // The menu is rebuilt at most about ten times a second, however fast the page reports changes.
  let pending: NodeJS.Timeout | null = null;
  let lastBuilt = 0;
  return {
    setState(next) {
      const nextSignature = JSON.stringify(next);
      if (nextSignature === signature) return;
      signature = nextSignature;
      state = next;
      if (pending) return;
      pending = setTimeout(
        () => {
          pending = null;
          lastBuilt = Date.now();
          apply();
        },
        Math.max(0, MENU_REBUILD_GAP_MS - (Date.now() - lastBuilt)),
      );
    },
  };
}
