import {
  IPC_CHANNELS,
  evaluateManifest,
  plainReleaseNotes,
  type UpdateCheckResult,
} from "@maiden-vault/core";
import { app, dialog, net, shell, type BrowserWindow, type MessageBoxOptions } from "electron";
import { autoUpdater } from "electron-updater";

// Help ▸ Check for Updates. The check is manual: nothing here runs on its own
// and nothing is sent but the request for the release information.
//
//   Installed app: electron-updater reads latest.yml from the newest GitHub Release
//     (publish settings are baked into the app by electron-builder). When something
//     newer exists the person chooses: on Windows it downloads (hash-checked),
//     then restarts into the new version, keeping files and settings; on a Mac it
//     opens the release page, because a Mac app can only replace itself once it is
//     signed (see IN_PLACE below and apps/desktop/INSTALLERS.md).
//   Unpackaged (development): a one-file JSON feed (updateManifestSchema) named by
//     VAULT_UPDATE_FEED, for trying the dialogs; otherwise "not set up".
//
// Nothing is downloaded until the person says so, and nothing is installed until
// they restart (or quit).

/** The release pages; a version's notes live at <this>/tag/v<version>. */
const RELEASES_URL = "https://github.com/Maidendev/vault/releases";

/**
 * Can this build replace itself? Windows: yes. macOS: not until the app is signed
 * and notarized (Squirrel.Mac refuses an unsigned update), so Mac sends people to
 * the download page. Flip the Mac case when the signing secrets exist.
 */
const IN_PLACE = process.platform === "win32";

/** No feed in a plain build: the self-check and development see "not set up". */
const UPDATE_FEED_URL: string | null = null;

const TIMEOUT_MS = 10_000;
const MAX_FEED_BYTES = 100_000;

/** The feed to ask: the built-in one, or `VAULT_UPDATE_FEED` in an unpackaged build (for trying it out). */
export function resolveFeedUrl(): string | null {
  const override = app.isPackaged ? undefined : process.env.VAULT_UPDATE_FEED;
  const candidate = override ?? UPDATE_FEED_URL;
  return candidate?.startsWith("https://") ? candidate : null;
}

export interface UpdateService {
  check(): Promise<UpdateCheckResult>;
  /** Can this build download and install a new version itself? */
  readonly canInstallInPlace: boolean;
  /** Download the version the last check found; `onProgress` gets 0..1. Rejects if it fails. */
  download(onProgress: (fraction: number) => void): Promise<void>;
  /** Close the app, install the downloaded version and open it again. */
  installAndRestart(): void;
}

/** The installed app asks GitHub's newest release (through electron-updater). */
async function checkInstalled(current: string): Promise<UpdateCheckResult> {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  try {
    const found = await autoUpdater.checkForUpdates();
    if (!found || !found.isUpdateAvailable) return { status: "upToDate", current };
    const { version, releaseNotes } = found.updateInfo;
    return {
      status: "available",
      current,
      version,
      url: `${RELEASES_URL}/tag/v${version}`,
      notes: plainReleaseNotes(releaseNotes),
    };
  } catch (e) {
    // No release published yet means nothing newer, not a network problem.
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      e.code === "ERR_UPDATER_LATEST_VERSION_NOT_FOUND"
    ) {
      return { status: "upToDate", current };
    }
    console.error("[updater] check failed:", e instanceof Error ? e.message : e);
    return { status: "failed", current, reason: "network" };
  }
}

export function createUpdateService(feedUrl: string | null = resolveFeedUrl()): UpdateService {
  const installed = app.isPackaged;
  return {
    canInstallInPlace: installed && IN_PLACE,

    async download(onProgress) {
      const listener = (p: { percent: number }) =>
        onProgress(Math.min(1, Math.max(0, p.percent / 100)));
      autoUpdater.on("download-progress", listener);
      try {
        await autoUpdater.downloadUpdate();
        // Declined the restart? It installs the next time the app is quit.
        autoUpdater.autoInstallOnAppQuit = true;
      } finally {
        autoUpdater.removeListener("download-progress", listener);
      }
    },

    installAndRestart() {
      autoUpdater.quitAndInstall(false, true);
    },

    async check() {
      const current = app.getVersion();
      if (installed) return checkInstalled(current);
      if (!feedUrl) return { status: "notConfigured", current };
      try {
        const response = await net.fetch(feedUrl, {
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: { accept: "application/json" },
          // A redirect could leave https; no cookies or cache are shared with the app's page.
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
        });
        if (!response.ok) return { status: "failed", current, reason: "network" };
        const declared = Number(response.headers.get("content-length") ?? 0);
        if (declared > MAX_FEED_BYTES) return { status: "failed", current, reason: "invalid" };
        const text = await response.text();
        if (text.length > MAX_FEED_BYTES) return { status: "failed", current, reason: "invalid" };
        return evaluateManifest(JSON.parse(text) as unknown, current);
      } catch (e) {
        return {
          status: "failed",
          current,
          reason: e instanceof SyntaxError ? "invalid" : "network",
        };
      }
    },
  };
}

function box(parent: BrowserWindow | null, options: MessageBoxOptions) {
  return parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
}

/** Download the new version with progress on the taskbar and in the page, then offer to restart into it. */
async function installInPlace(
  version: string,
  parent: BrowserWindow | null,
  updates: UpdateService,
): Promise<void> {
  const title = "Check for Updates";
  const say = (text: string, tone: "progress" | "done" | "error") => {
    if (parent && !parent.isDestroyed()) {
      parent.webContents.send(IPC_CHANNELS.notice, { text, tone, refresh: false });
    }
  };
  say(`Downloading Maiden Vault ${version}…`, "progress");
  try {
    await updates.download((fraction) => {
      if (parent && !parent.isDestroyed()) parent.setProgressBar(fraction);
      say(`Downloading Maiden Vault ${version}… ${(fraction * 100).toFixed(1)}%`, "progress");
    });
  } catch (e) {
    console.error("[updater] download failed:", e instanceof Error ? e.message : e);
    if (parent && !parent.isDestroyed()) parent.setProgressBar(-1);
    say("The update couldn't be downloaded.", "error");
    await box(parent, {
      type: "warning",
      title,
      message: "The update couldn't be downloaded.",
      detail:
        "Nothing was changed; you're still on your current version. Check your internet connection and try again.",
    });
    return;
  }
  if (parent && !parent.isDestroyed()) parent.setProgressBar(-1);
  say(`Maiden Vault ${version} is ready to install.`, "done");
  const { response } = await box(parent, {
    type: "info",
    title,
    message: `Maiden Vault ${version} is ready to install.`,
    detail:
      "Restart to finish. Your files and settings are kept. If you choose Later, it installs the next time you quit Maiden Vault.",
    buttons: ["Restart now", "Later"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) updates.installAndRestart();
}

/** Tell the person what the check found. */
export async function presentUpdateResult(
  result: UpdateCheckResult,
  parent: BrowserWindow | null,
  updates: UpdateService,
): Promise<void> {
  const title = "Check for Updates";
  switch (result.status) {
    case "notConfigured":
      await box(parent, {
        type: "info",
        title,
        message: "Update checking isn't set up for this build yet.",
        detail: `You're running Maiden Vault ${result.current}.`,
      });
      return;
    case "upToDate":
      await box(parent, {
        type: "info",
        title,
        message: "Maiden Vault is up to date.",
        detail: `You're running the latest version, ${result.current}.`,
      });
      return;
    case "failed":
      await box(parent, {
        type: "warning",
        title,
        message: "Couldn't check for updates.",
        detail:
          result.reason === "network"
            ? "Check your internet connection and try again."
            : "The update information wasn't in a form Maiden Vault could read.",
      });
      return;
    case "available": {
      const { response } = await box(parent, {
        type: "info",
        title,
        message: `Maiden Vault ${result.version} is available.`,
        detail: [`You're running ${result.current}.`, result.notes].filter(Boolean).join("\n\n"),
        buttons: [updates.canInstallInPlace ? "Download and install" : "Download", "Later"],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0 && updates.canInstallInPlace) {
        await installInPlace(result.version, parent, updates);
        return;
      }
      // Checked again here, so no future change to the feed code can open anything but https.
      if (response === 0 && /^https:\/\/[^/@?#\s]+(?:[/?#]|$)/.test(result.url)) {
        await shell.openExternal(result.url);
      }
      return;
    }
  }
}
