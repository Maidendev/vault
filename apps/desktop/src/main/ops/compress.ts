import { SourceError } from "@maiden-vault/core";
import { execFile } from "node:child_process";
import path from "node:path";

// Zipping with what the operating system already has, so there's nothing extra
// to ship: Windows 10 and later include bsdtar (`tar.exe`, which writes .zip
// when asked to), macOS has `ditto` and `zip`. Always an argument array, never
// a shell, and a name that starts with "-" is made a path so it can't be an option.

export interface ArchiveCommand {
  file: string;
  args: string[];
  /** Run from here, so the archive holds names, not full paths. */
  cwd: string;
}

/**
 * The command that zips `names` (all inside `parent`) into `out`.
 * VERIFY on macOS and Linux: only the Windows command has been run.
 */
export function archiveCommand(
  platform: NodeJS.Platform,
  out: string,
  parent: string,
  names: readonly string[],
): ArchiveCommand {
  const safe = names.map((n) => (n.startsWith("-") ? `./${n}` : n));
  if (platform === "win32") {
    const tar = path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
    // -a picks the zip format from the .zip in the output name.
    return { file: tar, args: ["-a", "-c", "-f", out, "-C", parent, ...safe], cwd: parent };
  }
  const only = names.length === 1 ? names[0] : undefined;
  if (platform === "darwin" && only !== undefined) {
    // ditto keeps Mac metadata; --keepParent puts the folder or file itself at the top.
    return {
      file: "/usr/bin/ditto",
      args: ["-c", "-k", "--keepParent", path.posix.join(parent, only), out],
      cwd: parent,
    };
  }
  return { file: "/usr/bin/zip", args: ["-r", "-q", out, ...safe], cwd: parent };
}

/** Run it and wait. Failures say only that the zip couldn't be made; details stay in the log. */
export function runArchive(command: ArchiveCommand): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      command.file,
      command.args,
      { cwd: command.cwd, windowsHide: true, maxBuffer: 1024 * 1024 },
      (error, _stdout, stderr) => {
        if (!error) return resolve();
        console.error("[zip] failed:", error.message, String(stderr).slice(0, 500));
        reject(new SourceError("internal", "The zip couldn't be made"));
      },
    );
  });
}
