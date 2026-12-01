import { app, type BrowserWindow } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

// A self-check for `npm run smoke:desktop`: drive the real window the way a
// person would (open a drive, open a folder, go back), write what was seen to
// result.json with two screenshots, and quit. Never runs in a packaged app.

interface SmokeResult {
  ok: boolean;
  error: string | null;
  title: string;
  /** Proof the renderer is boxed in. */
  isolation: { hasRequire: boolean; hasProcess: boolean; bridgeKeys: string[] };
  /** What the right-click menu on a folder offered. */
  menuItems: string[];
  /** The Favorites section after pinning. */
  favorites: string[];
  /** favorites.json as written by the main process. */
  favoritesOnDisk: string | null;
  /** The locations panel's width before and after resizing. */
  sidebarWidths: number[];
  resizeHandles: number;
  volumes: string[];
  /** The same list a few seconds later, once drive kinds have settled. */
  volumesSettled: string[];
  openedVolume: string | null;
  rootEntries: { name: string; kind: string }[];
  rootSummary: string | null;
  openedFolder: string | null;
  breadcrumbInFolder: string | null;
  breadcrumbAfterBack: string | null;
  consoleErrors: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function smokeOutDir(): string | null {
  return app.isPackaged ? null : (process.env.VAULT_SMOKE_OUT ?? null);
}

export function runSmoke(win: BrowserWindow, outDir: string): void {
  const result: SmokeResult = {
    ok: false,
    error: null,
    title: "",
    isolation: { hasRequire: true, hasProcess: true, bridgeKeys: [] },
    menuItems: [],
    favorites: [],
    favoritesOnDisk: null,
    sidebarWidths: [],
    resizeHandles: 0,
    volumes: [],
    volumesSettled: [],
    openedVolume: null,
    rootEntries: [],
    rootSummary: null,
    openedFolder: null,
    breadcrumbInFolder: null,
    breadcrumbAfterBack: null,
    consoleErrors: [],
  };

  win.webContents.on("console-message", (event) => {
    if (event.level === "error") result.consoleErrors.push(event.message);
  });

  const js = <T>(code: string) => win.webContents.executeJavaScript(code, true) as Promise<T>;

  async function until<T>(
    what: string,
    code: string,
    done: (value: T) => boolean,
    ms = 20_000,
  ): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
      const value = await js<T>(code);
      if (done(value)) return value;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      await sleep(150);
    }
  }

  const shot = async (name: string) => {
    const image = await win.webContents.capturePage();
    await fs.writeFile(path.join(outDir, name), image.toPNG());
  };

  const BREADCRUMB = `document.querySelector('nav[aria-label="Path"]')?.textContent ?? ''`;
  const ENTRIES = `Array.from(document.querySelectorAll('[data-entry-name]')).map((el) => ({ name: el.dataset.entryName, kind: el.dataset.entryKind }))`;
  const SETTLED = `Boolean(document.querySelector('[data-entry-count]') || document.querySelector('main [role="status"]')) && !document.querySelector('main [role="status"]')?.textContent?.includes('Reading')`;

  const steps = async () => {
    await fs.mkdir(outDir, { recursive: true });
    result.title = win.getTitle();
    result.isolation = await js(
      `({ hasRequire: typeof require !== 'undefined', hasProcess: typeof process !== 'undefined', bridgeKeys: Object.keys(window.vault ?? {}) })`,
    );

    await until<number>(
      "drives in the sidebar",
      `document.querySelectorAll('[data-volume-id]').length`,
      (n) => n > 0,
    );
    result.volumes = await js(
      `Array.from(document.querySelectorAll('[data-volume-id]')).map((el) => el.dataset.volumeKind + ' | ' + el.textContent)`,
    );

    // Open the drive named in VAULT_SMOKE_VOLUME (matched on its label), or the first one.
    const want = JSON.stringify(process.env.VAULT_SMOKE_VOLUME ?? "");
    result.openedVolume = await js(
      `(() => { const rows = Array.from(document.querySelectorAll('[data-volume-id]')); const row = rows.find((el) => ${want} && el.textContent.includes(${want})) ?? rows[0]; row.click(); return row.textContent; })()`,
    );
    await until<boolean>("the drive's top folder", SETTLED, Boolean);
    result.rootEntries = (await js<SmokeResult["rootEntries"]>(ENTRIES)).slice(0, 40);
    result.rootSummary = await js(
      `document.querySelector('[data-folder-title]')?.parentElement?.textContent ?? null`,
    );
    await shot("1-drive.png");

    const atRoot = await js<string>(BREADCRUMB);
    const folder = result.rootEntries.find((e) => e.kind === "folder");
    if (folder) {
      result.openedFolder = folder.name;
      await js(
        `Array.from(document.querySelectorAll('[data-entry-kind="folder"]')).find((el) => el.dataset.entryName === ${JSON.stringify(folder.name)}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
      );
      result.breadcrumbInFolder = await until<string>(
        "the breadcrumb to follow",
        BREADCRUMB,
        (text) => text !== atRoot,
      );
      await until<boolean>("the folder's contents", SETTLED, Boolean);
      await shot("2-folder.png");
      await js(`document.querySelector('button[aria-label="Back"]').click()`);
      result.breadcrumbAfterBack = await until<string>(
        "Back to return",
        BREADCRUMB,
        (text) => text === atRoot,
      );
    }

    // Right-click a folder, pin it, and see it arrive in Favorites and on disk.
    if (folder) {
      await js(
        `Array.from(document.querySelectorAll('[data-entry-kind="folder"]')).find((el) => el.dataset.entryName === ${JSON.stringify(folder.name)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 320 }))`,
      );
      result.menuItems = await until<string[]>(
        "the right-click menu",
        `Array.from(document.querySelectorAll('[role="menuitem"]')).map((el) => el.textContent)`,
        (items) => items.length > 0,
      );
      await js(
        `Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === 'Pin to Favorites').click()`,
      );
      result.favorites = await until<string[]>(
        "the pinned folder in Favorites",
        `Array.from(document.querySelectorAll('[data-favorite-path]')).map((el) => el.textContent)`,
        (list) => list.length > 0,
      );
      const file = path.join(app.getPath("userData"), "favorites.json");
      for (let i = 0; i < 40 && result.favoritesOnDisk === null; i += 1) {
        result.favoritesOnDisk = await fs.readFile(file, "utf8").catch(() => null);
        if (result.favoritesOnDisk === null) await sleep(100);
      }
    }

    // Widen the locations panel from the keyboard (the same code path as dragging).
    const SIDEBAR_WIDTH = `Math.round(document.querySelector('aside[aria-label="Locations"]').getBoundingClientRect().width)`;
    const before = await js<number>(SIDEBAR_WIDTH);
    await js(
      `(() => { const handle = document.querySelector('[role="separator"]'); for (let i = 0; i < 4; i += 1) handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`,
    );
    await sleep(200);
    const afterKeys = await js<number>(SIDEBAR_WIDTH);

    // Then drag the same edge 100 px to the right with real mouse events.
    const grip = await js<{ x: number; y: number }>(
      `(() => { const r = document.querySelector('[role="separator"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 200) }; })()`,
    );
    win.webContents.sendInputEvent({ type: "mouseMove", x: grip.x, y: grip.y });
    win.webContents.sendInputEvent({
      type: "mouseDown",
      x: grip.x,
      y: grip.y,
      button: "left",
      clickCount: 1,
    });
    for (let dx = 20; dx <= 100; dx += 20) {
      win.webContents.sendInputEvent({
        type: "mouseMove",
        x: grip.x + dx,
        y: grip.y,
        button: "left",
        modifiers: ["leftbuttondown"],
      });
      await sleep(30);
    }
    win.webContents.sendInputEvent({
      type: "mouseUp",
      x: grip.x + 100,
      y: grip.y,
      button: "left",
      clickCount: 1,
    });
    await sleep(200);
    result.sidebarWidths = [before, afterKeys, await js<number>(SIDEBAR_WIDTH)];
    await shot("4-pinned-and-resized.png");
    result.resizeHandles = await js<number>(
      `document.querySelectorAll('[role="separator"]').length`,
    );

    // On Windows, USB hard drives are told apart by a slower background query.
    // Give it a few seconds, then record the list as it ends up.
    const VOLUMES = `Array.from(document.querySelectorAll('[data-volume-id]')).map((el) => el.dataset.volumeKind + ' | ' + el.textContent)`;
    const settleBy = Date.now() + 8_000;
    do {
      result.volumesSettled = await js<string[]>(VOLUMES);
      if (result.volumesSettled.some((v) => !v.startsWith("internal"))) break;
      await sleep(250);
    } while (Date.now() < settleBy);
    await shot("3-back.png");
    result.ok = true;
  };

  win.webContents.once("did-finish-load", () => {
    steps()
      .catch((e: unknown) => {
        result.error = e instanceof Error ? e.message : String(e);
      })
      .then(async () => {
        await fs.mkdir(outDir, { recursive: true });
        await fs.writeFile(path.join(outDir, "result.json"), JSON.stringify(result, null, 2));
      })
      .finally(() => app.exit(result.ok ? 0 : 1));
  });
}
