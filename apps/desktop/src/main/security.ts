import { app, protocol, session, type WebContents } from "electron";
import fs from "node:fs/promises";
import path from "node:path";

// Everything that keeps the renderer in its box: the app's own protocol, the
// Content-Security-Policy, and the rules for where a window may navigate.

export const APP_SCHEME = "vault-app";
const APP_HOST = "renderer";
export const APP_ENTRY_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;

/** Shipped builds: only the app's own files. No inline script, no remote anything. */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");

/** Development only: Vite's hot reload needs inline script, injected styles and a websocket. */
const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' ws://127.0.0.1:* ws://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join("; ");

const MIME: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/**
 * The Vite dev server to load instead of the built files. Only honoured in an
 * unpackaged app, and only for this machine.
 */
export function resolveDevUrl(): string | null {
  const raw = process.env.VAULT_DEV_URL;
  if (app.isPackaged || !raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:") return null;
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return null;
    return url.origin + "/";
  } catch {
    return null;
  }
}

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

/** Serves the built renderer from `rendererDir` at vault-app://renderer/, with the CSP on every reply. */
export function installAppProtocol(rendererDir: string): void {
  const root = path.resolve(rendererDir);
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== APP_HOST) return new Response("Not found", { status: 404 });
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) return new Response("Forbidden", { status: 403 });
    try {
      const body = await fs.readFile(file);
      return new Response(new Uint8Array(body), {
        headers: {
          "content-type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
          "content-security-policy": CSP,
          "x-content-type-options": "nosniff",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

/** Development: put the dev CSP on what the Vite server sends. */
export function installDevCsp(devUrl: string): void {
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: [`${devUrl}*`] },
    (details, callback) => {
      callback({
        responseHeaders: { ...details.responseHeaders, "Content-Security-Policy": [DEV_CSP] },
      });
    },
  );
}

/** Is this URL the app itself (the built files, or the dev server when one is in use)? */
export function isAppUrl(raw: string, devUrl: string | null): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST) return true;
    return devUrl !== null && url.origin === new URL(devUrl).origin;
  } catch {
    return false;
  }
}

/** No pop-ups, no webviews, no navigating away from the app, no permission prompts. */
export function lockDown(contents: WebContents, devUrl: string | null): void {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url, devUrl)) event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
}

export function denyAllPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
}
