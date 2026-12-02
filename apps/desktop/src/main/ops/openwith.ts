import { SourceError, splitExt } from "@maiden-vault/core";
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { z } from "zod";

// "Open with": which apps can open a file, and launching one of them.
//
// Windows has no Electron API for this, so a fixed PowerShell script reads the
// registry the way Explorer's "Open with" does (the file type's OpenWithList and
// OpenWithProgids, the user's choice, the default). Store apps have no plain
// program path there, so they appear only through "Choose another program…",
// which is Windows' own chooser. macOS asks NSWorkspace through a fixed JXA
// script. VERIFY the macOS parts on a Mac: they have not been run.
//
// The page only ever gets names and opaque ids back; only a program this file
// listed for that file type is ever launched.

export interface AppHandler {
  /** Absolute path of the program (Windows) or the .app bundle (macOS). */
  path: string;
  name: string;
}

export type RunText = (
  file: string,
  args: string[],
  env?: Record<string, string>,
) => Promise<string>;

export const runText: RunText = (file, args, env) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        timeout: 20_000,
        maxBuffer: 4 * 1024 * 1024,
        env: env ? { ...process.env, ...env } : process.env,
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });

const POWERSHELL = path.win32.join(
  process.env.SystemRoot ?? "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);

// Fixed script. The only input is $env:VAULT_EXT, an extension checked by the
// caller to be a dot and 1–8 letters or digits.
const WINDOWS_HANDLERS = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ext = $env:VAULT_EXT
$classes = 'Registry::HKEY_CLASSES_ROOT'
$mru = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\$ext"
$exes = @(); $progs = @()
foreach ($root in @("$mru\\OpenWithList", "$classes\\$ext\\OpenWithList", "$classes\\SystemFileAssociations\\$ext\\OpenWithList")) {
  if (Test-Path $root) {
    $item = Get-Item $root
    foreach ($n in $item.GetValueNames()) { if ($n -ne 'MRUList') { $exes += [string]$item.GetValue($n) } }
    foreach ($k in Get-ChildItem $root) { $exes += $k.PSChildName }
  }
}
foreach ($root in @("$mru\\OpenWithProgids", "$classes\\$ext\\OpenWithProgids", "$classes\\SystemFileAssociations\\$ext\\OpenWithProgids")) {
  if (Test-Path $root) { foreach ($n in (Get-Item $root).GetValueNames()) { if ($n) { $progs += $n } } }
}
$choice = (Get-ItemProperty "$mru\\UserChoice").ProgId
if ($choice) { $progs += $choice }
$default = (Get-ItemProperty "$classes\\$ext").'(default)'
if ($default) { $progs += $default }
function FromCommand($cmd) {
  if (-not $cmd) { return $null }
  $cmd = $cmd.Trim()
  if ($cmd.StartsWith('"')) { $e = $cmd.IndexOf('"', 1); if ($e -gt 0) { return $cmd.Substring(1, $e - 1) } }
  else { $m = [regex]::Match($cmd, '^(.*?\\.exe)', 'IgnoreCase'); if ($m.Success) { return $m.Groups[1].Value } }
  return $null
}
$found = @{}
foreach ($exe in ($exes | Select-Object -Unique)) {
  $p = FromCommand ((Get-ItemProperty "$classes\\Applications\\$exe\\shell\\open\\command").'(default)')
  if (-not $p) { $p = FromCommand ((Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$exe").'(default)') }
  if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { $found[$p.ToLower()] = $p }
}
foreach ($prog in ($progs | Select-Object -Unique)) {
  $p = FromCommand ((Get-ItemProperty "$classes\\$prog\\shell\\open\\command").'(default)')
  if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { $found[$p.ToLower()] = $p }
}
$out = foreach ($p in $found.Values) {
  $d = (Get-Item -LiteralPath $p).VersionInfo.FileDescription
  if (-not $d) { $d = [IO.Path]::GetFileNameWithoutExtension($p) }
  [pscustomobject]@{ path = $p; name = [string]$d }
}
ConvertTo-Json -InputObject @($out) -Compress
`;

// Fixed script. The file path arrives as an argument, never inside the script text.
const MAC_HANDLERS = `
ObjC.import('AppKit');
function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0]);
  const apps = $.NSWorkspace.sharedWorkspace.URLsForApplicationsToOpenURL(url);
  const out = [];
  for (let i = 0; i < apps.count; i += 1) out.push(ObjC.unwrap(apps.objectAtIndex(i).path));
  return JSON.stringify(out);
}
`;

/** Programs that run whatever they're handed. They're never offered as a way to "open" a file. */
const INTERPRETERS = new Set([
  "cmd",
  "powershell",
  "pwsh",
  "wscript",
  "cscript",
  "mshta",
  "rundll32",
  "regsvr32",
  "msiexec",
  "bash",
  "sh",
  "zsh",
  "python",
  "python3",
  "node",
  "osascript",
]);

function baseOf(p: string, platform: NodeJS.Platform): string {
  return (platform === "win32" ? path.win32 : path.posix).basename(p);
}

export function isInterpreter(appPath: string, platform: NodeJS.Platform): boolean {
  const base = baseOf(appPath, platform).toLowerCase();
  return INTERPRETERS.has(base.replace(/\.exe$/, ""));
}

const windowsRowsSchema = z.array(
  z.object({ path: z.string().min(1).max(1024), name: z.string().min(1).max(200) }),
);

/**
 * A menu-sized name. Some apps register a whole sentence as their description
 * ("MaidenPlayer — A professional cross-platform video player…"): keep the part
 * before the dash, and fall back to the program's file name if it's still long.
 */
export function shortAppName(name: string, appPath: string, platform: NodeJS.Platform): string {
  const p = platform === "win32" ? path.win32 : path.posix;
  const first = (name.split(/\s[—–-]\s|:\s/)[0] ?? name).trim();
  if (first !== "" && first.length <= 40) return first;
  return p.basename(appPath, p.extname(appPath));
}

function tidy(apps: AppHandler[], platform: NodeJS.Platform): AppHandler[] {
  const p = platform === "win32" ? path.win32 : path.posix;
  const seen = new Set<string>();
  return apps
    .filter((app) => p.isAbsolute(app.path) && !isInterpreter(app.path, platform))
    .map((app) => ({ path: app.path, name: shortAppName(app.name, app.path, platform) }))
    .filter((app) => {
      const key = app.path.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 40);
}

/** What the Windows script printed. Anything unreadable gives an empty list. */
export function parseWindowsHandlers(output: string): AppHandler[] {
  try {
    const rows = windowsRowsSchema.parse(JSON.parse(output.trim() === "" ? "[]" : output));
    return tidy(rows, "win32");
  } catch {
    return [];
  }
}

/** What the macOS script printed: a list of .app paths. */
export function parseMacHandlers(output: string): AppHandler[] {
  try {
    const paths = z.array(z.string().max(1024)).parse(JSON.parse(output.trim()));
    const apps = paths
      .filter((p) => p.endsWith(".app"))
      .map((p) => ({ path: p, name: path.posix.basename(p, ".app") }));
    return tidy(apps, "darwin");
  } catch {
    return [];
  }
}

/** The apps that can open `filePath`. Empty when there's nothing to offer (or on Linux). */
export async function listApps(
  filePath: string,
  platform: NodeJS.Platform,
  run: RunText = runText,
): Promise<AppHandler[]> {
  if (platform === "win32") {
    const ext = splitExt(path.win32.basename(filePath)).ext;
    if (!/^\.[A-Za-z0-9]{1,8}$/.test(ext)) return [];
    const output = await run(
      POWERSHELL,
      ["-NoProfile", "-NonInteractive", "-NoLogo", "-Command", WINDOWS_HANDLERS],
      { VAULT_EXT: ext },
    );
    return parseWindowsHandlers(output);
  }
  if (platform === "darwin") {
    const output = await run("/usr/bin/osascript", [
      "-l",
      "JavaScript",
      "-e",
      MAC_HANDLERS,
      filePath,
    ]);
    return parseMacHandlers(output);
  }
  return [];
}

export interface LaunchCommand {
  file: string;
  args: string[];
}

/** How to open `filePath` with `appPath`: the program gets the file as its only argument. */
export function launchCommand(
  platform: NodeJS.Platform,
  appPath: string,
  filePath: string,
): LaunchCommand {
  if (platform === "darwin") return { file: "/usr/bin/open", args: ["-a", appPath, filePath] };
  return { file: appPath, args: [filePath] };
}

/** Start it and leave it running on its own. Resolves once it has started. */
export function launch(command: LaunchCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.once("error", () => reject(new SourceError("internal", "That app couldn't be started")));
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/** Windows' own "How do you want to open this file?" chooser, which lists every app including Store apps. */
export function windowsChooser(filePath: string): LaunchCommand {
  const rundll = path.win32.join(
    process.env.SystemRoot ?? "C:\\Windows",
    "System32",
    "rundll32.exe",
  );
  return { file: rundll, args: ["shell32.dll,OpenAs_RunDLL", filePath] };
}
