import { evaluateManifest, type UpdateCheckResult } from "@maiden-vault/core";
import { app, dialog, net, shell, type BrowserWindow, type MessageBoxOptions } from "electron";

// Help ▸ Check for Updates. The check is manual: nothing here runs on its own
// and nothing is sent but the request for the feed. A feed is one small JSON
// file (updateManifestSchema in packages/core/src/update.ts); this reads it,
// compares versions and, if there's something newer, offers to open the
// download page in the browser. It never downloads or installs by itself.

/**
 * Where the release feed lives. Not set yet: until it is, the menu item says so.
 * TODO(Maiden): point this at the real feed (or swap the whole service for
 * electron-updater once installers and signing exist).
 */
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
}

export function createUpdateService(feedUrl: string | null = resolveFeedUrl()): UpdateService {
  return {
    async check() {
      const current = app.getVersion();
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

/** Tell the person what the check found. */
export async function presentUpdateResult(
  result: UpdateCheckResult,
  parent: BrowserWindow | null,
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
        buttons: ["Download", "Later"],
        defaultId: 0,
        cancelId: 1,
      });
      // Checked again here, so no future change to the feed code can open anything but https.
      if (response === 0 && /^https:\/\/[^/@?#\s]+(?:[/?#]|$)/.test(result.url)) {
        await shell.openExternal(result.url);
      }
      return;
    }
  }
}
