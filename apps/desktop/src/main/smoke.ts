import { IPC_CHANNELS, type UpdateCheckResult } from "@maiden-vault/core";
import { Menu, app, type BrowserWindow, type MenuItem } from "electron";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { locateAbsolutePath } from "./fs/locate";
import { ffmpegBinary } from "./media/ffmpeg";
import type { UpdateService } from "./updater";
import type { VolumeService } from "./volumes";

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
  /** The path bar before and after the page is reloaded inside a folder: it should reopen there. */
  restore: { before: string | null; after: string | null };
  /** The menu bar as built: top-level labels, then the Help items. */
  menuBar: { top: string[]; help: string[]; view: string[] };
  /** What Help ▸ Check for Updates finds (no dialog in a self-check). */
  updateCheck: UpdateCheckResult["status"] | null;
  /** Only filled when VAULT_SMOKE_OPEN names a folder with media in it. */
  media: {
    opened: string | null;
    cards: number;
    pictureCards: number;
    picturesLoaded: number;
    video: {
      name: string;
      readyState: number;
      width: number;
      duration: number;
      error: string | null;
      playedTo: number;
      /** What the playback clock did over 2.4 s after Play, for diagnosing stalls. */
      timeline: string;
      seekedTo: number;
      fullscreen: boolean;
    } | null;
    imagePreview: { name: string; width: number } | null;
    /** The Details panel for the selected video: one line per section, "Video: Codec=… | Level=…". */
    details: string[] | null;
    /** Several videos selected at once: the grid of players, and Play pressed on the first. */
    group: { selected: number; tiles: number; playing: boolean } | null;
  };
  /** Several items, batch rename, search and the folder tree, in the throwaway temp folder. */
  multi: {
    rangeSelected: string[];
    afterCtrlClick: string[];
    groupTiles: number;
    footer: string;
    groupMenu: string[];
    renameRows: string[];
    renamedOnDisk: string[];
    selectedAfterRename: string[];
    searchNames: string[];
    searchTitle: string;
    searchCleared: boolean;
    treeActive: boolean;
    treeChild: boolean;
    treeOpened: string;
    topBarButtons: string[];
  };
  /** A script's scene folders made through the dialog, then two shots sorted into them. */
  scenes: {
    scriptMenu: string[];
    folderRows: string[];
    foldersOnDisk: string[];
    sortRows: string[];
    sortedOnDisk: string[];
  };
  /** A folder's right-click ▸ Indexing submenu: before it is on, while on, and after Stop. */
  indexing: { before: string[]; on: string[]; afterStop: string[] };
  /**
   * Content search, against a pretend Twelve Labs (canned answers, no network): one real
   * clip made with ffmpeg, the estimate it gets, sending it, and its removal on Stop.
   */
  content: {
    clipMade: boolean;
    facts: string[];
    sendLabel: string;
    summary: string;
    calls: string[];
    confirms: string[];
  };
  /**
   * Only filled when VAULT_SMOKE_PLAYBACK names a clip the window can't decode as it is
   * (ProRes, DNxHR, MXF, HEVC) and/or VAULT_SMOKE_SEQUENCE names one frame of an image sequence.
   */
  playback: { clip: PlayOutcome | null; sequence: (PlayOutcome & { label: string }) | null };
  /** Right-click menus, Open with, zipping, a refused drop and a drag-out, in a throwaway temp folder. */
  fileOps: {
    fileMenu: string[];
    openWithApps: string[];
    zipHeader: string;
    originalKept: boolean;
    notice: string;
    folderMenu: string[];
    dropNotice: string | null;
    stillAlive: boolean;
  };
  /** The thumbnail slider: the view and column counts at the ends and in a narrow window. */
  sizing: {
    list: string | null;
    listRows: number;
    largest: number;
    narrowColumns: number;
    narrowWidth: number;
  };
  /** Where the preview panel ended up after dragging its header to the bottom, and after reset. */
  docking: {
    before: string | null;
    after: string | null;
    afterReset: string | null;
    zones: number;
  };
  consoleErrors: string[];
}

/** What happened when a file was selected and played in the preview panel. */
interface PlayOutcome {
  name: string;
  /** The "Preparing preview" progress bar was shown while a proxy was made. */
  preparing: boolean;
  width: number;
  duration: number;
  /** Where the playback clock was after 1.5 s of play. */
  playedTo: number;
  error: string | null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function smokeOutDir(): string | null {
  return app.isPackaged ? null : (process.env.VAULT_SMOKE_OUT ?? null);
}

/**
 * A pretend Twelve Labs for the self-check: canned answers, and no network. The
 * self-check never has the real key and never calls the real service.
 */
export function smokeTwelveLabs(): { fetch: typeof globalThis.fetch; calls: string[] } {
  const calls: string[] = [];
  let assets = 0;
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  return {
    calls,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const route = url.pathname.slice("/v1.3".length);
      calls.push(`${method} ${route}`);
      if (method === "POST" && route === "/indexes") return answer(201, { _id: "smokeindex" });
      if (method === "POST" && route === "/assets") {
        assets += 1;
        return answer(201, { _id: `smokeasset${assets}`, status: "processing" });
      }
      if (method === "POST") return answer(202, { _id: "smokeindexed" });
      if (method === "DELETE") return answer(200, {});
      const last = route.split("/").pop() ?? "x";
      return answer(200, { _id: last, status: "ready" });
    },
  };
}

export function runSmoke(
  win: BrowserWindow,
  outDir: string,
  services: {
    volumes: VolumeService;
    updates: UpdateService;
    /** What the pretend Twelve Labs was asked, and what the person would have been asked. */
    content: { calls: string[]; confirms: string[] };
  },
): void {
  const result: SmokeResult = {
    menuBar: { top: [], help: [], view: [] },
    updateCheck: null,
    media: {
      opened: null,
      cards: 0,
      pictureCards: 0,
      picturesLoaded: 0,
      video: null,
      imagePreview: null,
      details: null,
      group: null,
    },
    multi: {
      rangeSelected: [],
      afterCtrlClick: [],
      groupTiles: 0,
      footer: "",
      groupMenu: [],
      renameRows: [],
      renamedOnDisk: [],
      selectedAfterRename: [],
      searchNames: [],
      searchTitle: "",
      searchCleared: false,
      treeActive: false,
      treeChild: false,
      treeOpened: "",
      topBarButtons: [],
    },
    scenes: { scriptMenu: [], folderRows: [], foldersOnDisk: [], sortRows: [], sortedOnDisk: [] },
    indexing: { before: [], on: [], afterStop: [] },
    content: { clipMade: false, facts: [], sendLabel: "", summary: "", calls: [], confirms: [] },
    playback: { clip: null, sequence: null },
    fileOps: {
      fileMenu: [],
      openWithApps: [],
      zipHeader: "",
      originalKept: false,
      notice: "",
      folderMenu: [],
      dropNotice: null,
      stillAlive: false,
    },
    sizing: { list: null, listRows: 0, largest: 0, narrowColumns: 0, narrowWidth: 0 },
    docking: { before: null, after: null, afterReset: null, zones: 0 },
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
    restore: { before: null, after: null },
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
      if (Date.now() > deadline) {
        // A picture of the window at the moment it gave up shows what was really on screen.
        const image = await win.webContents.capturePage().catch(() => null);
        if (image) {
          await fs.writeFile(path.join(outDir, "timeout.png"), image.toPNG()).catch(() => {});
        }
        throw new Error(`Timed out waiting for ${what} (last seen: ${JSON.stringify(value)})`);
      }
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
    const SIDEBAR_WIDTH = `Math.round(document.querySelector('[data-panel="locations"]').getBoundingClientRect().width)`;
    const before = await js<number>(SIDEBAR_WIDTH);
    await js(
      `(() => { const handle = document.querySelector('[data-splitter="left"]'); for (let i = 0; i < 4; i += 1) handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`,
    );
    await sleep(200);
    const afterKeys = await js<number>(SIDEBAR_WIDTH);

    // Then drag the same edge 100 px to the right with real mouse events.
    const grip = await js<{ x: number; y: number }>(
      `(() => { const r = document.querySelector('[data-splitter="left"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 200) }; })()`,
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

    // ----- The menu bar and the update check -----
    const menu = Menu.getApplicationMenu();
    const plainLabel = (item: MenuItem) => item.label.replaceAll("&", "");
    const shownItems = (name: string) =>
      (menu?.items.find((i) => plainLabel(i) === name)?.submenu?.items ?? [])
        .filter((i) => i.visible && i.type !== "separator")
        .map(plainLabel);
    result.menuBar = {
      top: menu?.items.map(plainLabel) ?? [],
      help: shownItems("Help"),
      view: shownItems("View"),
    };
    result.updateCheck = (await services.updates.check()).status;

    // ----- Thumbnails, preview, size slider, docking, narrow window -----
    // Opens the folder named in VAULT_SMOKE_OPEN the way File ▸ Open Folder does:
    // a command from the main process to the page.
    const mediaFolder = process.env.VAULT_SMOKE_OPEN;
    if (mediaFolder) {
      const place = locateAbsolutePath(await services.volumes.list(), mediaFolder);
      if (!place) throw new Error(`VAULT_SMOKE_OPEN isn't on a connected drive: ${mediaFolder}`);
      win.webContents.send(IPC_CHANNELS.menuCommand, { id: "openLocation", ...place });
      const wantTitle = place.path.split("/").at(-1) ?? "";
      await until<string>(
        "the media folder to open",
        `document.querySelector('[data-folder-title]')?.textContent ?? ''`,
        (text) => text === wantTitle,
      );
      await until<boolean>("the media folder's contents", SETTLED, Boolean);
      result.media.opened = wantTitle;

      const COUNTS = `({ cards: document.querySelectorAll('[data-entry-name]').length, pictureCards: Array.from(document.querySelectorAll('[data-entry-kind]')).filter((el) => el.dataset.entryKind === 'video' || el.dataset.entryKind === 'image').length, loaded: Array.from(document.querySelectorAll('img[data-thumb]')).filter((i) => i.complete && i.naturalWidth > 0).length })`;
      type Counts = { cards: number; pictureCards: number; loaded: number };
      await until<Counts>(
        "pictures on the cards",
        COUNTS,
        (c) => c.pictureCards === 0 || c.loaded > 0,
        30_000,
      );
      await sleep(4_000);
      const counts = await js<Counts>(COUNTS);
      result.media.cards = counts.cards;
      result.media.pictureCards = counts.pictureCards;
      result.media.picturesLoaded = counts.loaded;
      await shot("5-thumbnails.png");

      // Select a video: it should load in the preview, play, seek and go full screen.
      const videoName = await js<string | null>(
        `(() => { const el = document.querySelector('[data-entry-kind="video"]'); if (!el) return null; el.click(); return el.dataset.entryName; })()`,
      );
      if (videoName) {
        await sleep(600);
        const outcome = await js<NonNullable<SmokeResult["media"]["video"]>>(`(async () => {
          const out = { name: ${JSON.stringify(videoName)}, readyState: 0, width: 0, duration: 0, error: null, playedTo: 0, timeline: '', seekedTo: 0, fullscreen: false };
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const v = document.querySelector('[data-preview-video]');
          if (!v) { out.error = 'no player (shown the "can\\'t play" message)'; return out; }
          const once = (name, ms) => Promise.race([new Promise((r) => v.addEventListener(name, r, { once: true })), wait(ms)]);
          if (v.readyState < 1) await once('loadedmetadata', 8000);
          out.readyState = v.readyState; out.width = v.videoWidth; out.duration = v.duration || 0;
          if (v.error) { out.error = v.error.message || 'media error ' + v.error.code; return out; }
          try {
            let waiting = 0;
            v.addEventListener('waiting', () => { waiting += 1; });
            await v.play();
            const samples = [];
            for (let i = 0; i < 6; i += 1) { await wait(400); samples.push(Math.round(v.currentTime * 100) / 100); }
            out.playedTo = v.currentTime;
            const end = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
            out.timeline = 'clock ' + samples.join(' → ') + ' s; paused=' + v.paused + ' readyState=' + v.readyState + ' networkState=' + v.networkState + ' waiting=' + waiting + ' buffered to ' + end.toFixed(1) + ' s';
          } catch (e) { out.error = 'play: ' + e.message; }
          if (out.duration > 4) { const seeked = once('seeked', 6000); v.currentTime = out.duration / 2; await seeked; out.seekedTo = v.currentTime; }
          try { await v.requestFullscreen(); out.fullscreen = document.fullscreenElement !== null; await document.exitFullscreen(); } catch (e) { out.error = (out.error ?? '') + ' fullscreen: ' + e.message; }
          v.pause();
          await wait(1200);
          return out;
        })()`);
        result.media.video = outcome;
        await shot("6-video-preview.png");

        // The Details panel reads everything inside the file (codec, level, colour, audio …).
        result.media.details = await until<string[]>(
          "the file details in the Details panel",
          `Array.from(document.querySelectorAll('section')).filter((s) => s.querySelector('h3')).map((s) => s.querySelector('h3').textContent + ': ' + Array.from(s.querySelectorAll('dt')).map((dt) => dt.textContent + '=' + dt.nextElementSibling?.textContent).join(' | '))`,
          (sections) => sections.length > 0,
          15_000,
        ).catch(() => []);
        await shot("6c-details.png");
      }

      // Select an image: it should appear in the preview.
      const imageName = await js<string | null>(
        `(() => { const el = document.querySelector('[data-entry-kind="image"]'); if (!el) return null; el.click(); return el.dataset.entryName; })()`,
      );
      if (imageName) {
        const width = await until<number>(
          "the image in the preview",
          `document.querySelector('[data-preview-image]')?.naturalWidth ?? 0`,
          (w) => w > 0,
          15_000,
        ).catch(() => 0);
        result.media.imagePreview = { name: imageName, width };
        await shot("6b-image-preview.png");
      }

      // Several videos at once: the preview becomes a grid with a player for each (read-only).
      const picks = await js<string[]>(
        `Array.from(document.querySelectorAll('[data-entry-kind="video"]')).slice(0, 3).map((el) => el.dataset.entryName)`,
      );
      if (picks.length >= 2) {
        const pick = (name: string, ctrl: boolean) =>
          js(
            `document.querySelector('[data-entry-name=${JSON.stringify(name)}]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: ${ctrl} }))`,
          );
        for (const [i, name] of picks.entries()) await pick(name, i > 0);
        const tiles = await until<number>(
          "the grouped preview",
          `document.querySelectorAll('[data-group-tile]').length`,
          (n) => n === picks.length,
        ).catch(() => 0);
        await sleep(2_500); // posters load
        await shot("6d-group-preview.png");
        await js(
          `document.querySelector('[data-group-tile] button[aria-label^="Play "]')?.click()`,
        );
        const playing = await until<boolean>(
          "a player inside the first tile",
          `(() => { const v = document.querySelector('[data-group-tile] video'); return Boolean(v) && v.readyState >= 1; })()`,
          Boolean,
          60_000,
        ).catch(() => false);
        await shot("6e-group-playing.png");
        result.media.group = { selected: picks.length, tiles, playing };
      }
    }

    // ----- Playing what the window can't decode: a proxy clip and an image sequence -----
    // Both name a file (not a folder). The folder is opened and the file clicked, then
    // the panel is watched until a player appears and the clock moves.
    const openInPanel = async (absFile: string) => {
      const place = locateAbsolutePath(await services.volumes.list(), path.dirname(absFile));
      if (!place) throw new Error(`Not on a connected drive: ${absFile}`);
      win.webContents.send(IPC_CHANNELS.menuCommand, { id: "openLocation", ...place });
      const wantTitle = place.path.split("/").at(-1) ?? "";
      await until<string>(
        "the playback folder to open",
        `document.querySelector('[data-folder-title]')?.textContent ?? ''`,
        (text) => text === wantTitle,
      );
      await until<boolean>("the playback folder's contents", SETTLED, Boolean);
      const name = path.basename(absFile);
      const clicked = await js<boolean>(
        `(() => { const el = document.querySelector('[data-entry-name=${JSON.stringify(name)}]'); if (!el) return false; el.click(); return true; })()`,
      );
      if (!clicked) throw new Error(`${name} isn't in the folder listing`);
      return name;
    };
    const WATCH_PLAYER = `(async () => {
      const out = { preparing: false, width: 0, duration: 0, playedTo: 0, error: null };
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const deadline = Date.now() + 90000;
      let v = null;
      while (Date.now() < deadline) {
        v = document.querySelector('[data-preview-video]');
        if (v) break;
        if (document.querySelector('[role="progressbar"]')) out.preparing = true;
        const failure = Array.from(document.querySelectorAll('[role="status"]')).map((e) => e.textContent ?? '').find((t) => t.includes("can't be played") || t.includes("can't play"));
        if (failure) { out.error = failure; return out; }
        await wait(150);
      }
      if (!v) { out.error = 'no player appeared within 90 s'; return out; }
      const once = (name, ms) => Promise.race([new Promise((r) => v.addEventListener(name, r, { once: true })), wait(ms)]);
      if (v.readyState < 1) await once('loadedmetadata', 8000);
      out.width = v.videoWidth; out.duration = v.duration || 0;
      if (v.error) { out.error = v.error.message || 'media error ' + v.error.code; return out; }
      try { await v.play(); await wait(1500); out.playedTo = v.currentTime; } catch (e) { out.error = 'play: ' + e.message; }
      v.pause();
      return out;
    })()`;

    const clipFile = process.env.VAULT_SMOKE_PLAYBACK;
    if (clipFile) {
      const name = await openInPanel(clipFile);
      const outcome = await js<Omit<PlayOutcome, "name">>(WATCH_PLAYER);
      result.playback.clip = { name, ...outcome };
      await shot("6c-proxy-clip.png");
    }

    const frameFile = process.env.VAULT_SMOKE_SEQUENCE;
    if (frameFile) {
      const name = await openInPanel(frameFile);
      const label = await until<string>(
        "the sequence bar",
        `document.querySelector('[data-sequence-label]')?.textContent ?? ''`,
        Boolean,
        15_000,
      ).catch(() => "");
      await shot("6d-sequence-frame.png");
      if (label) {
        await js(`document.querySelector('[data-sequence-play]').click()`);
        const outcome = await js<Omit<PlayOutcome, "name">>(WATCH_PLAYER);
        result.playback.sequence = { name, label, ...outcome };
        await shot("6e-sequence-playing.png");
      } else {
        result.playback.sequence = {
          name,
          label: "",
          preparing: false,
          width: 0,
          duration: 0,
          playedTo: 0,
          error: "no sequence bar appeared for this frame",
        };
      }
    }

    // The slider's far left is the list: one line per file.
    await js(`document.querySelector('button[aria-label="File names only"]').click()`);
    await sleep(300);
    result.sizing.list = await js(`document.querySelector('[data-view]')?.dataset.view ?? null`);
    result.sizing.listRows = await js(`document.querySelectorAll('[role="option"]').length`);
    await shot("7-list.png");
    await js(`document.querySelector('button[aria-label="Largest thumbnails"]').click()`);
    await sleep(300);
    result.sizing.largest = Number(
      await js(`document.querySelector('[data-view]')?.dataset.columns ?? 0`),
    );
    await js(
      `(() => { const input = document.querySelector('[data-size-slider]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, '5'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`,
    );
    await sleep(300);

    // Drag the Preview panel's header to the bottom of the window with the real mouse.
    const DOCK_OF_PREVIEW = `document.querySelector('[data-panel="preview"]')?.closest('[data-dock]')?.dataset.dock ?? null`;
    result.docking.before = await js(DOCK_OF_PREVIEW);
    const rects = await js<{ from: { x: number; y: number }; to: { x: number; y: number } }>(
      `(() => { const h = document.querySelector('[data-panel-header="preview"]').getBoundingClientRect(); const files = document.querySelector('main[aria-label="Files"]').parentElement.parentElement.getBoundingClientRect(); return { from: { x: Math.round(h.left + h.width * 0.4), y: Math.round(h.top + h.height / 2) }, to: { x: Math.round(files.left + files.width * 0.5), y: Math.round(files.top + files.height * 0.85) } }; })()`,
    );
    win.webContents.sendInputEvent({ type: "mouseMove", ...rects.from });
    win.webContents.sendInputEvent({
      type: "mouseDown",
      ...rects.from,
      button: "left",
      clickCount: 1,
    });
    for (let step = 1; step <= 10; step += 1) {
      win.webContents.sendInputEvent({
        type: "mouseMove",
        x: Math.round(rects.from.x + ((rects.to.x - rects.from.x) * step) / 10),
        y: Math.round(rects.from.y + ((rects.to.y - rects.from.y) * step) / 10),
        button: "left",
        modifiers: ["leftbuttondown"],
      });
      await sleep(30);
    }
    await sleep(150);
    result.docking.zones = await js(`document.querySelectorAll('[data-drop-zone]').length`);
    await shot("8a-dragging.png");
    win.webContents.sendInputEvent({ type: "mouseUp", ...rects.to, button: "left", clickCount: 1 });
    await sleep(400);
    result.docking.after = await js(DOCK_OF_PREVIEW);
    await shot("8b-preview-below.png");

    // Reset the layout the way View ▸ Panels ▸ Reset Layout does.
    win.webContents.send(IPC_CHANNELS.menuCommand, { id: "layout.reset" });
    await sleep(400);
    result.docking.afterReset = await js(DOCK_OF_PREVIEW);

    // ----- Right-click: Open, Open with, Compress; dropping and dragging -----
    // A throwaway folder in the OS temp directory (never one of the person's drives).
    const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "vault-smoke-ops-"));
    try {
      await fs.writeFile(path.join(scratch, "notes.txt"), "hello from the self-check");
      await fs.mkdir(path.join(scratch, "Sub"));
      await fs.writeFile(path.join(scratch, "Sub", "a.txt"), "inside");
      const here = locateAbsolutePath(await services.volumes.list(), scratch);
      if (!here) throw new Error("the temp folder isn't on a connected drive");
      win.webContents.send(IPC_CHANNELS.menuCommand, { id: "openLocation", ...here });
      const scratchName = path.basename(scratch);
      await until<string>(
        "the temp folder to open",
        `document.querySelector('[data-folder-title]')?.textContent ?? ''`,
        (text) => text === scratchName,
      );
      await until<boolean>("the temp folder's contents", SETTLED, Boolean);

      const ROOT_LABELS = `(() => { const root = document.querySelector('[role="menu"]'); return root ? Array.from(root.querySelectorAll(':scope > div > [role="menuitem"]')).map((b) => b.textContent) : []; })()`;
      const rightClick = (name: string) =>
        js(
          `document.querySelector('[data-entry-name=${JSON.stringify(name)}]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 300 }))`,
        );
      const closeMenu = () =>
        js(
          `(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`,
        );

      // A file: Open, Open with ▸ (real apps from the registry), Compress, Show, Copy Path.
      await rightClick("notes.txt");
      result.fileOps.fileMenu = await until<string[]>(
        "the file's right-click menu",
        ROOT_LABELS,
        (labels) => labels.length > 0,
      );
      await js(
        `(() => { const b = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent.startsWith('Open with')); b.parentElement.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })()`,
      );
      result.fileOps.openWithApps = await until<string[]>(
        "the Open with list",
        `(() => { const sub = document.querySelector('[role="menu"] [role="menu"]'); return sub ? Array.from(sub.querySelectorAll(':scope > div > [role="menuitem"]')).map((b) => b.textContent) : []; })()`,
        (labels) => labels.length > 0 && !labels.some((l) => l?.startsWith("Looking")),
        20_000,
      );
      await shot("10-open-with.png");
      await closeMenu();
      await closeMenu();
      await sleep(200);

      // Compress through the menu: a real zip appears beside the file; the file is untouched.
      await rightClick("notes.txt");
      await until<string[]>("the menu again", ROOT_LABELS, (labels) => labels.length > 0);
      await js(
        `Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent.startsWith('Compress to')).click()`,
      );
      await until<boolean>(
        "notes.zip to appear",
        `Boolean(document.querySelector('[data-entry-name="notes.zip"]'))`,
        Boolean,
        30_000,
      );
      const zipBytes = await fs
        .readFile(path.join(scratch, "notes.zip"))
        .catch(() => Buffer.alloc(0));
      result.fileOps.zipHeader = zipBytes.subarray(0, 2).toString();
      result.fileOps.originalKept =
        (await fs.readFile(path.join(scratch, "notes.txt"), "utf8").catch(() => "")) ===
        "hello from the self-check";
      result.fileOps.notice = await js(
        `document.querySelector('[aria-live="polite"]')?.textContent ?? ''`,
      );

      // A folder: Open, Compress, Pin, Show, Copy Path.
      await rightClick("Sub");
      result.fileOps.folderMenu = await until<string[]>(
        "the folder's right-click menu",
        ROOT_LABELS,
        (labels) => labels.length > 0,
      );
      await closeMenu();
      await sleep(200);

      // A drop of something that isn't a file on disk is refused with a reason, not silently.
      await js(
        `(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'x.txt')); document.querySelector('[role="listbox"]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`,
      );
      result.fileOps.dropNotice = await until<string>(
        "the refused drop's message",
        `document.querySelector('[aria-live="polite"]')?.textContent ?? ''`,
        (text) => text.includes("aren't files"),
        8_000,
      ).catch((e: unknown) => String(e));

      // Dragging out can't be driven from here: startDrag enters the system's modal drag
      // loop, which waits for a real mouse button, so a synthetic dragstart freezes the
      // app. It's checked by hand instead. This only confirms the page is still healthy.
      result.fileOps.stillAlive = await js<boolean>(
        `document.querySelector('[role="listbox"]') !== null`,
      );

      // ----- Several items at once, batch rename, search and the folder tree -----
      for (const name of ["take_a.mov", "take_b.mov", "take_c.mov", "still_1.png"]) {
        await fs.writeFile(path.join(scratch, name), "x");
      }
      await fs.mkdir(path.join(scratch, "Sub", "Deep"), { recursive: true });
      await fs.writeFile(path.join(scratch, "Sub", "Deep", "take_deep.mov"), "x");
      win.webContents.send(IPC_CHANNELS.menuCommand, { id: "view.refresh" });
      await until<boolean>(
        "the new files to be listed",
        `Boolean(document.querySelector('[data-entry-name="take_c.mov"]'))`,
        Boolean,
      );

      const SELECTED = `Array.from(document.querySelectorAll('[role="option"][aria-selected="true"]')).map((el) => el.dataset.entryName)`;
      const click = (name: string, mods: { ctrl?: boolean; shift?: boolean } = {}) =>
        js(
          `document.querySelector('[data-entry-name=${JSON.stringify(name)}]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: ${mods.ctrl === true}, shiftKey: ${mods.shift === true} }))`,
        );
      const type = (selector: string, text: string) =>
        js(
          `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`,
        );

      // Click one, Shift-click another: the run between them. Ctrl-click takes one out.
      await click("take_a.mov");
      await click("take_c.mov", { shift: true });
      result.multi.rangeSelected = await until<string[]>(
        "the range",
        SELECTED,
        (s) => s.length === 3,
      );
      await click("take_b.mov", { ctrl: true });
      result.multi.afterCtrlClick = await until<string[]>(
        "Ctrl-click to deselect",
        SELECTED,
        (s) => s.length === 2,
      );
      result.multi.groupTiles = await until<number>(
        "the grouped preview",
        `document.querySelectorAll('[data-group-tile]').length`,
        (n) => n === 2,
      );
      result.multi.footer = await js(
        `document.querySelector('[aria-live="polite"]')?.textContent ?? ''`,
      );
      await shot("11-multi-select.png");

      // Right-click on part of the selection acts on all of it; Batch Rename shows the plan first.
      await rightClick("take_a.mov");
      result.multi.groupMenu = await until<string[]>(
        "the menu for several items",
        ROOT_LABELS,
        (labels) => labels.length > 0,
      );
      await js(
        `Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent.startsWith('Batch Rename')).click()`,
      );
      await until<boolean>(
        "the rename dialog",
        `Boolean(document.querySelector('[role="dialog"]'))`,
        Boolean,
      );
      await type('[role="dialog"] input', "ep_{counter:3}_{original}");
      result.multi.renameRows = await until<string[]>(
        "the rename plan",
        `Array.from(document.querySelectorAll('[role="dialog"] ul[aria-label="What will be renamed"] li')).map((li) => li.textContent)`,
        (rows) => rows.some((row) => row?.includes("ep_001_take_a.mov")),
      );
      await until<boolean>(
        "Rename to be ready",
        `(() => { const b = document.querySelector('[data-rename-confirm]'); return Boolean(b) && !b.disabled; })()`,
        Boolean,
      );
      await shot("12-batch-rename.png");
      await js(`document.querySelector('[data-rename-confirm]').click()`);
      await until<boolean>(
        "the dialog to close",
        `!document.querySelector('[role="dialog"]')`,
        Boolean,
      );
      result.multi.renamedOnDisk = (await fs.readdir(scratch))
        .filter((n) => n.startsWith("take_") || n.startsWith("ep_"))
        .sort();
      result.multi.selectedAfterRename = await until<string[]>(
        "the renamed items to be selected",
        SELECTED,
        (s) => s.length === 2 && s.every((n) => n?.startsWith("ep_")),
        15_000,
      );

      // Search by name finds items in subfolders too; clearing it brings the folder back.
      await type('input[type="search"]', "deep");
      result.multi.searchNames = await until<string[]>(
        "search results",
        `Array.from(document.querySelectorAll('[data-entry-name]')).map((el) => el.dataset.entryName)`,
        (names) => names.includes("take_deep.mov"),
        15_000,
      );
      result.multi.searchTitle = await js(
        `document.querySelector('[data-folder-title]')?.textContent ?? ''`,
      );
      await shot("13-search.png");
      await js(`document.querySelector('button[aria-label="Clear search"]').click()`);
      result.multi.searchCleared = await until<boolean>(
        "the folder to come back",
        `Boolean(document.querySelector('[data-entry-name="notes.txt"]'))`,
        Boolean,
      );

      // The tree in the left column: the open folder is marked, branches open, and a click navigates.
      const treeNode = (rel: string) => `[data-tree-path=${JSON.stringify(rel)}]`;
      result.multi.treeActive = await until<boolean>(
        "the open folder in the tree",
        `Boolean(document.querySelector('${treeNode(here.path)}[aria-current="true"]'))`,
        Boolean,
        30_000,
      ).catch(() => false);
      await js(`document.querySelector('${treeNode(here.path)}').previousElementSibling.click()`);
      await until<boolean>(
        "the open folder's own branch in the tree",
        `Boolean(document.querySelector('${treeNode(`${here.path}/Sub`)}'))`,
        Boolean,
        15_000,
      );
      await js(
        `document.querySelector('${treeNode(`${here.path}/Sub`)}').previousElementSibling.click()`,
      );
      result.multi.treeChild = await until<boolean>(
        "Sub's folders in the tree",
        `Boolean(document.querySelector('${treeNode(`${here.path}/Sub/Deep`)}'))`,
        Boolean,
        15_000,
      ).catch(() => false);
      await shot("14-tree.png");
      await js(`document.querySelector('${treeNode(`${here.path}/Sub/Deep`)}').click()`);
      result.multi.treeOpened = await until<string>(
        "Deep to open from the tree",
        BREADCRUMB,
        (text) => text.endsWith("Deep"),
      );
      result.multi.topBarButtons = await js(
        `Array.from(document.querySelectorAll('header button')).map((b) => (b.textContent ?? '').trim()).filter(Boolean)`,
      );

      // ----- A script: its scene folders, then shots sorted into them -----
      const shoot = path.join(scratch, "Shoot");
      await fs.mkdir(shoot);
      await fs.writeFile(
        path.join(shoot, "harbor.fountain"),
        [
          "Title: Harbor Lights",
          "",
          "INT. OFFICE - DAY #1#",
          "",
          "Mara reads the ledger.",
          "",
          "EXT. PIER - NIGHT #2#",
          "",
          "The boats knock together.",
          "",
        ].join(String.fromCharCode(10)),
      );
      await fs.writeFile(path.join(shoot, "HL_Sc001_T01.mov"), "x");
      await fs.writeFile(path.join(shoot, "2-1.mov"), "x");
      await fs.writeFile(path.join(shoot, "A003_C012.mov"), "x");
      win.webContents.send(IPC_CHANNELS.menuCommand, {
        id: "openLocation",
        volumeId: here.volumeId,
        path: `${here.path}/Shoot`,
      });
      await until<boolean>(
        "the script to be listed",
        `Boolean(document.querySelector('[data-entry-name="harbor.fountain"]'))`,
        Boolean,
      );
      await rightClick("harbor.fountain");
      result.scenes.scriptMenu = await until<string[]>(
        "the script's right-click menu",
        ROOT_LABELS,
        (labels) => labels.length > 0,
      );
      await js(
        `Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent.startsWith('Make Scene Folders')).click()`,
      );
      result.scenes.folderRows = await until<string[]>(
        "the scene folder list",
        `Array.from(document.querySelectorAll('[data-scene-folders-rows] li')).map((li) => li.textContent)`,
        (rows) => rows.length === 2 && rows.every((row) => row?.endsWith("New")),
      );
      await until<boolean>(
        "Create to be ready",
        `(() => { const b = document.querySelector('[data-scene-folders-confirm]'); return Boolean(b) && !b.disabled; })()`,
        Boolean,
      );
      await shot("15-scene-folders.png");
      await js(`document.querySelector('[data-scene-folders-confirm]').click()`);
      await until<boolean>(
        "the scene folders dialog to close",
        `!document.querySelector('[role="dialog"]')`,
        Boolean,
      );
      result.scenes.foldersOnDisk = (await fs.readdir(shoot, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();

      // The folder now has a script attached: its header offers to sort the loose files.
      await until<boolean>(
        "the sort button",
        `Boolean(document.querySelector('[data-scene-sort-open]'))`,
        Boolean,
      );
      await js(`document.querySelector('[data-scene-sort-open]').click()`);
      result.scenes.sortRows = await until<string[]>(
        "the sorting list",
        `Array.from(document.querySelectorAll('[data-scene-sort-rows] label')).map((el) => el.textContent)`,
        (rows) => rows.length === 2,
      );
      await until<boolean>(
        "Move to be ready",
        `(() => { const b = document.querySelector('[data-scene-sort-confirm]'); return Boolean(b) && !b.disabled; })()`,
        Boolean,
      );
      await shot("16-scene-sort.png");
      await js(`document.querySelector('[data-scene-sort-confirm]').click()`);
      await until<boolean>(
        "the sorting dialog to close",
        `!document.querySelector('[role="dialog"]')`,
        Boolean,
      );
      for (const folder of result.scenes.foldersOnDisk) {
        for (const name of await fs.readdir(path.join(shoot, folder))) {
          result.scenes.sortedOnDisk.push(`${folder}/${name}`);
        }
      }
      result.scenes.sortedOnDisk.push(
        ...(await fs.readdir(shoot)).filter((n) => n.endsWith(".mov")).map((n) => `(loose) ${n}`),
      );

      // Indexing: off until asked for, and switched on from a folder's right-click menu.
      const indexedName = result.scenes.foldersOnDisk[0] ?? "";
      // One real clip (six seconds of test pattern) for content search to look at.
      result.content.clipMade = await new Promise<boolean>((resolve) => {
        const binary = ffmpegBinary();
        if (!binary) return resolve(false);
        execFile(
          binary,
          [
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=6:size=640x360:rate=24",
            "-pix_fmt",
            "yuv420p",
            "-y",
            path.join(shoot, indexedName, "content_check.mp4"),
          ],
          { windowsHide: true, timeout: 30_000 },
          (error) => resolve(!error),
        );
      });
      const ALL_LABELS = `Array.from(document.querySelectorAll('[role="menuitem"]')).map((b) => b.textContent)`;
      const clickItem = (label: string) =>
        js(
          `Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent === ${JSON.stringify(label)}).click()`,
        );
      const indexingMenu = async (wanted: string): Promise<string[]> => {
        await rightClick(indexedName);
        const rootLabels = await until<string[]>("the folder's menu", ROOT_LABELS, (labels) =>
          labels.includes("Indexing"),
        );
        await clickItem("Indexing");
        const all = await until<string[]>("the Indexing submenu", ALL_LABELS, (labels) =>
          labels.includes(wanted),
        );
        return all.filter((label) => !rootLabels.includes(label));
      };
      result.indexing.before = await indexingMenu("Index This Folder");
      await clickItem("Index This Folder");
      await sleep(400);
      result.indexing.on = await indexingMenu("Stop Indexing");
      await shot("17-indexing.png");

      // Content search: the estimate, Send, and the clip becoming searchable.
      await clickItem("Send Clips for Content Search…");
      await until<boolean>(
        "the estimate to be ready",
        `(() => { const b = document.querySelector("[data-content-send]"); return Boolean(b) && !b.disabled; })()`,
        Boolean,
      );
      result.content.facts = await js<string[]>(
        `Array.from(document.querySelectorAll("[data-content-facts] dd.font-mono")).map((el) => el.textContent)`,
      );
      result.content.sendLabel = await js<string>(
        `document.querySelector("[data-content-send]").textContent.trim()`,
      );
      await shot("18-content-estimate.png");
      await js(`document.querySelector("[data-content-send]").click()`);
      await until<boolean>(
        "the estimate to close",
        `!document.querySelector("[data-content-dialog]")`,
        Boolean,
      );
      let menuOpen = false;
      for (let tries = 0; tries < 40 && !menuOpen; tries += 1) {
        const labels = await indexingMenu("Stop Indexing");
        result.content.summary = labels.find((l) => l.startsWith("Content search:")) ?? "";
        if (result.content.summary.includes("1 ready")) {
          menuOpen = true;
          await shot("19-content-sent.png");
        } else {
          await closeMenu();
          await sleep(500);
        }
      }
      if (!menuOpen) await indexingMenu("Stop Indexing");
      await clickItem("Stop Indexing");
      for (let tries = 0; tries < 20; tries += 1) {
        if (services.content.calls.some((c) => c.startsWith("DELETE"))) break;
        await sleep(250);
      }
      result.content.calls = [...services.content.calls];
      result.content.confirms = [...services.content.confirms];
      await sleep(400);
      result.indexing.afterStop = await indexingMenu("Index This Folder");
      await closeMenu();
    } finally {
      await fs.rm(scratch, { recursive: true, force: true });
    }

    // Squeeze the window: the Files area should still fit one column of items.
    win.setSize(380, 720);
    await sleep(600);
    result.sizing.narrowWidth = await js(
      `Math.round(document.querySelector('main[aria-label="Files"]').getBoundingClientRect().width)`,
    );
    result.sizing.narrowColumns = Number(
      await js(`document.querySelector('[data-columns]')?.dataset.columns ?? 0`),
    );
    await shot("9-narrow.png");
    win.setSize(1440, 900);
    await sleep(300);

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

    // Reopening: go into a folder, reload the page (what quitting and starting again
    // does to the page), and it should come back to the same folder.
    // The earlier steps ended inside a scratch folder that is gone now, so start from the drive.
    await js(
      `(() => { const rows = Array.from(document.querySelectorAll('[data-volume-id]')); const row = rows.find((el) => ${want} && el.textContent.includes(${want})) ?? rows[0]; row.click(); })()`,
    );
    await until<boolean>("the drive's top folder again", SETTLED, Boolean);
    const inside = (await js<{ name: string; kind: string }[]>(ENTRIES)).find(
      (e) => e.kind === "folder",
    );
    if (inside) {
      await js(
        `Array.from(document.querySelectorAll('[data-entry-kind="folder"]')).find((el) => el.dataset.entryName === ${JSON.stringify(inside.name)}).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`,
      );
      const before = await until<string>(
        "the folder to open before the reload",
        BREADCRUMB,
        (text) => text.includes(inside.name),
      );
      result.restore.before = before;
      await sleep(600); // the remembered place is saved shortly after it changes
      const loaded = new Promise<void>((resolve) =>
        win.webContents.once("did-finish-load", resolve),
      );
      win.webContents.reload();
      await loaded;
      result.restore.after = await until<string>(
        "the folder to reopen after the reload",
        BREADCRUMB,
        (text) => text === before,
      );
    }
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
