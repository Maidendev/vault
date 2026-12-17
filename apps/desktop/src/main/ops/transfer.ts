import {
  SourceError,
  baseName,
  createRateTracker,
  formatBytes,
  joinRelPath,
  parentRelPath,
  type EntryRef,
  type JournalEntry,
  type TransferMode,
  type TransferProgress,
  type Volume,
} from "@maiden-vault/core";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PauseGate, copyItem, isCancel, isWithin, planCopy, type CopyItem } from "./copy";
import type { Journal } from "./journal";

// Copy, move and delete between any two places Vault can see. The rules are the
// ones the rest of Vault follows: a plan the person has seen (a dialog listing what
// will change), a journal line written first, nothing replaced, nothing erased.
//
//  - Copy: every file is copied under a free name, and its size is checked.
//  - Move on one drive: each item is renamed into place. Instant, nothing is copied.
//  - Move between drives: copy and check everything, and only then move the original
//    to the Recycle Bin / Trash. If anything fails the original stays where it was.
//  - Delete: moved to the Recycle Bin / Trash, never erased by Vault.
//
// No Electron imports: the dialogs and the trash come in through the context, so this
// is tested against real temp folders.

const PROGRESS_EVERY_MS = 250;
const SHOWN = 8;

export interface TransferContext {
  platform: NodeJS.Platform;
  journal: Journal;
  confirm(question: {
    message: string;
    detail: string;
    accept: string;
    /** Makes Cancel the default button. */
    danger?: boolean;
  }): Promise<boolean>;
  trash(absPath: string): Promise<void>;
  /** Called about four times a second while something runs, and once more at the end. */
  progress(progress: TransferProgress): void;
  notice(notice: { text: string; tone: "done" | "error"; refresh: boolean }): void;
  /** The drive and real folder a reference points into (the item itself is not followed). */
  place(ref: EntryRef): Promise<{ volume: Volume; parentAbs: string; name: string; abs: string }>;
  /** A folder on a connected drive, as a real path. */
  resolve(ref: EntryRef): Promise<{ volume: Volume; abs: string }>;
  entry(
    id: string,
    action: JournalEntry["action"],
    status: JournalEntry["status"],
    ops: JournalEntry["ops"],
  ): JournalEntry;
  refFor(volumeId: string, relPath: string): EntryRef;
  /** Replaceable in tests, which only have one disk. */
  sameDrive?: (folderA: string, folderB: string) => Promise<boolean>;
  fingerprintOf(stats: { size: number; mtimeMs: number; isDirectory(): boolean }): string;
}

export interface TransferOps {
  transfer(
    refs: EntryRef[],
    dest: EntryRef,
    mode: TransferMode,
    /** `newFolder`: make a folder of this name inside `dest` (once the person agrees) and put the items in it. */
    opts?: { newFolder?: string },
  ): Promise<{ status: "done" | "cancelled"; count: number }>;
  trashItems(refs: EntryRef[]): Promise<{ status: "trashed" | "cancelled"; count: number }>;
  control(id: string, action: "pause" | "resume" | "cancel"): void;
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What went wrong, in words a person can act on. */
function describeFailure(e: unknown): string {
  if (e instanceof SourceError) return e.message;
  switch ((e as NodeJS.ErrnoException | null)?.code) {
    case "ENOSPC":
      return "The destination drive is full.";
    case "EBUSY":
    case "EPERM":
    case "EACCES":
      return "A file is open in another program or protected.";
    case "ENOENT":
      return "A file disappeared during the transfer. Was a drive disconnected?";
    case "EIO":
    case "ENXIO":
    case "ENODEV":
    case "ENETDOWN":
    case "ENOTCONN":
    case "EHOSTUNREACH":
    case "ETIMEDOUT":
    case "UNKNOWN":
      return "A drive stopped responding.";
    default:
      return "Something went wrong while copying.";
  }
}

/**
 * Are two folders on the same drive, so that a move between them is a rename? Decided by the
 * device number; when it can't be told (0, or a folder that can't be read) the answer is no,
 * which means copy-and-check, the safe way.
 */
async function onSameDrive(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([
    fs.stat(a).catch(() => null),
    fs.stat(b).catch(() => null),
  ]);
  return first !== null && second !== null && first.dev !== 0 && first.dev === second.dev;
}

const exists = (abs: string) =>
  fs.lstat(abs).then(
    () => true,
    () => false,
  );

interface Reporter {
  state: {
    phase: TransferProgress["phase"];
    current: string;
    itemsDone: number;
    itemsTotal: number;
    bytesDone: number;
    bytesTotal: number;
  };
  resumed(): void;
  /** Send an update now, without waiting for the next tick (after a change of phase). */
  push(): void;
  finish(phase: "done" | "cancelled" | "error", message: string): void;
}

interface Job {
  id: string;
  abort: AbortController;
  gate: PauseGate;
  report: Reporter | null;
}

export function createTransferOps(ctx: TransferContext): TransferOps {
  const trashName = ctx.platform === "win32" ? "Recycle Bin" : "Trash";
  const caseless = ctx.platform !== "linux";
  const norm = (p: string) => (caseless ? path.resolve(p).toLowerCase() : path.resolve(p));
  let active: Job | null = null;

  /** Sends progress four times a second, with a speed and a time left worked out from the last few seconds. */
  function startReport(
    id: string,
    kind: TransferProgress["kind"],
    from: string,
    to: string,
  ): Reporter {
    const rate = createRateTracker();
    const state: Reporter["state"] = {
      phase: "preparing",
      current: "",
      itemsDone: 0,
      itemsTotal: 0,
      bytesDone: 0,
      bytesTotal: 0,
    };
    const send = (message: string) => {
      rate.sample(Date.now(), state.bytesDone);
      const idle = state.phase !== "running";
      ctx.progress({
        id,
        kind,
        phase: state.phase,
        from,
        to,
        current: state.current,
        itemsDone: state.itemsDone,
        itemsTotal: state.itemsTotal,
        bytesDone: state.bytesDone,
        bytesTotal: state.bytesTotal,
        bytesPerSecond: idle ? 0 : rate.bytesPerSecond(),
        secondsLeft: idle ? null : rate.secondsLeft(state.bytesTotal - state.bytesDone),
        message,
      });
    };
    const timer = setInterval(() => send(""), PROGRESS_EVERY_MS);
    send("");
    return {
      state,
      resumed: () => rate.reset(),
      push: () => send(""),
      finish(phase, message) {
        clearInterval(timer);
        state.phase = phase;
        if (phase === "done") {
          state.itemsDone = state.itemsTotal;
          state.bytesDone = state.bytesTotal;
        }
        send(message);
      },
    };
  }

  const label = (volume: Volume, rel: string) => (rel === "" ? volume.name : baseName(rel));

  function begin(): Job {
    if (active) {
      throw new SourceError(
        "invalid",
        "Another copy, move or delete is still running. Wait for it to finish.",
      );
    }
    const job: Job = {
      id: randomUUID(),
      abort: new AbortController(),
      gate: new PauseGate(),
      report: null,
    };
    active = job;
    return job;
  }

  /** Drop items that sit inside another selected folder: the folder takes them along. */
  function withoutNested<T extends { abs: string }>(items: T[]): T[] {
    return items.filter(
      (item) =>
        !items.some(
          (other) =>
            other !== item &&
            norm(other.abs) !== norm(item.abs) &&
            isWithin(norm(other.abs), norm(item.abs)),
        ),
    );
  }

  return {
    control(id, action) {
      const job = active;
      if (!job || job.id !== id) return;
      const state = job.report?.state;
      if (action === "pause") {
        job.gate.pause();
        if (state?.phase === "running") state.phase = "paused";
      } else {
        if (action === "cancel") job.abort.abort();
        job.gate.resume();
        job.report?.resumed();
        if (state?.phase === "paused") state.phase = "running";
      }
    },

    async transfer(refs, givenRef, mode, opts) {
      const job = begin();
      let report: Reporter | null = null;
      let finished = false;
      try {
        // With `newFolder` the items go into a folder that doesn't exist yet: it is made
        // inside the given one only after the person agrees. `placeAbs` is the folder that
        // is there now, used wherever the disk has to be asked something.
        const newFolder = opts?.newFolder;
        const { volume: destVolume, abs: placeAbs } = await ctx.resolve(givenRef);
        if (destVolume.readOnly) throw new SourceError("denied", "That drive is read-only");
        if (!(await fs.lstat(placeAbs).catch(() => null))?.isDirectory()) {
          throw new SourceError("invalid", "Items can only be put into a folder");
        }
        const destAbs = newFolder === undefined ? placeAbs : path.join(placeAbs, newFolder);
        const destRef =
          newFolder === undefined
            ? givenRef
            : ctx.refFor(givenRef.volumeId, joinRelPath(givenRef.path, newFolder));
        if (newFolder !== undefined && (await exists(destAbs))) {
          throw new SourceError("invalid", `“${newFolder}” already exists there`);
        }

        const seen = new Set<string>();
        let found: { ref: EntryRef; abs: string; volume: Volume }[] = [];
        for (const ref of refs) {
          if (ref.path === "") {
            throw new SourceError(
              "invalid",
              "A whole drive can't be copied or moved. Pick the folders inside it.",
            );
          }
          const key = `${ref.volumeId}\n${ref.path}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const at = await ctx.place(ref);
          if (mode === "move" && at.volume.readOnly) {
            throw new SourceError(
              "denied",
              `“${at.volume.name}” is read-only, so nothing can be moved off it`,
            );
          }
          if (!(await exists(at.abs))) {
            throw new SourceError("notFound", `“${at.name}” isn't there any more`);
          }
          found.push({ ref, abs: at.abs, volume: at.volume });
        }
        found = withoutNested(found);
        // Moving something to the folder it is already in does nothing.
        if (mode === "move") {
          found = found.filter((s) => norm(path.dirname(s.abs)) !== norm(destAbs));
          if (found.length === 0) {
            throw new SourceError("invalid", "Those items are already in that folder.");
          }
        }
        const first = found[0];
        if (!first) throw new SourceError("invalid", "There was nothing to copy");

        const verb = mode === "move" ? "Move" : "Copy";
        const fromLabel = label(first.volume, parentRelPath(first.ref.path));
        const toLabel = newFolder ?? label(destVolume, destRef.path);
        report = startReport(job.id, mode, fromLabel, toLabel);
        job.report = report;

        const plan = await planCopy(
          destAbs,
          found.map((s) => s.abs),
        );
        if (plan.items.length === 0) {
          throw new SourceError("invalid", "There was nothing there to copy");
        }
        const refOf = new Map(found.map((s) => [norm(s.abs), s.ref] as const));

        // Which items can be moved by renaming (same drive), and which must be copied.
        const sameDrive = ctx.sameDrive ?? onSameDrive;
        const renamed = new Set<CopyItem>();
        if (mode === "move") {
          for (const item of plan.items) {
            if (await sameDrive(path.dirname(item.src), placeAbs)) renamed.add(item);
          }
        }
        const copying = plan.items.filter((item) => !renamed.has(item));
        const copyBytes = copying.reduce(
          (sum, item) => sum + item.files.reduce((n, f) => n + f.size, 0),
          0,
        );

        // Enough room, before anything is written.
        if (copyBytes > 0) {
          const space = await fs.statfs(placeAbs).catch(() => null);
          const free = space ? Number(space.bavail) * Number(space.bsize) : null;
          if (free !== null && copyBytes > free) {
            throw new SourceError(
              "invalid",
              `There isn't enough room on “${toLabel}”: ${formatBytes(copyBytes)} needed, ${formatBytes(free)} free.`,
            );
          }
        }

        const shown = plan.items.slice(0, SHOWN).map((item) => {
          const original = path.basename(item.src);
          return item.destName === original
            ? `• ${original}`
            : `• ${original} → saved as ${item.destName} (that name is taken)`;
        });
        if (plan.items.length > SHOWN) {
          shown.push(`…and ${plural(plan.items.length - SHOWN, "more item", "more items")}`);
        }
        const how =
          mode === "copy"
            ? "The originals stay where they are."
            : copying.length === 0
              ? "Same drive: the items are moved in place, instantly. Nothing is copied."
              : `Moving to another drive copies every file first, checks each copy's size, and only then moves the original to the ${trashName}. If anything fails, the original stays where it is.`;
        const undo =
          mode === "move" && copying.length > 0
            ? `Undo can't bring a move between drives back by itself; the originals are in the ${trashName}.`
            : "You can undo this from File ▸ Undo Last File Change.";
        const detail = [
          newFolder === undefined
            ? ""
            : `A new folder “${newFolder}” will be made in “${label(destVolume, givenRef.path)}”.`,
          shown.join("\n"),
          `${plural(plan.fileCount, "file", "files")}, ${formatBytes(plan.bytes)}.`,
          plan.skipped > 0
            ? `${plural(plan.skipped, "link or unreadable item", "links or unreadable items")} will be left out.`
            : "",
          how,
          "Nothing is replaced. You can pause or cancel while it runs.",
          undo,
        ]
          .filter(Boolean)
          .join("\n\n");
        const approved =
          !job.abort.signal.aborted &&
          (await ctx.confirm({
            message: `${verb} ${plural(plan.items.length, "item", "items")} ${mode === "move" ? "to" : "into"} ${newFolder === undefined ? "" : "a new folder "}“${toLabel}”?`,
            detail,
            accept: verb,
          }));
        if (!approved) {
          finished = true;
          report.finish("cancelled", "");
          return { status: "cancelled" as const, count: 0 };
        }

        // The new folder: its own journal entry, written before it is made, so Undo can
        // take it away again (only while it is empty) after the items have gone back.
        if (newFolder !== undefined) {
          const folderId = randomUUID();
          const made = (status: JournalEntry["status"], fingerprint: string | null) =>
            ctx.entry(folderId, "create", status, [{ from: null, to: destRef, fingerprint }]);
          await ctx.journal.append(made("planned", null));
          try {
            await fs.mkdir(destAbs);
          } catch (e) {
            await ctx.journal.append(made("failed", null)).catch(() => {});
            throw new SourceError(
              "internal",
              (e as NodeJS.ErrnoException).code === "EEXIST"
                ? `“${newFolder}” appeared there meanwhile. Nothing was changed.`
                : `The folder “${newFolder}” couldn't be made.`,
            );
          }
          await ctx.journal.append(made("done", "dir"));
        }

        const toRef = (name: string) =>
          ctx.refFor(destRef.volumeId, joinRelPath(destRef.path, name));
        const fromRef = (item: CopyItem): EntryRef | null => refOf.get(norm(item.src)) ?? null;
        const id = job.id;
        await ctx.journal.append(
          ctx.entry(
            id,
            mode,
            "planned",
            plan.items.map((item) => ({
              from: fromRef(item),
              to: toRef(item.destName),
              fingerprint: null,
            })),
          ),
        );

        report.state.itemsTotal = plan.fileCount;
        report.state.bytesTotal = copyBytes;
        const state = report.state;
        state.phase = job.gate.isPaused ? "paused" : "running";
        report.push();

        const done: JournalEntry["ops"] = [];
        const leftBehind: JournalEntry["ops"] = [];
        const stuck: string[] = [];
        let cancelled = false;
        let failure: unknown = null;

        for (const item of plan.items) {
          if (job.abort.signal.aborted) {
            cancelled = true;
            break;
          }
          const op = (fingerprint: string | null) => ({
            from: fromRef(item),
            to: toRef(item.destName),
            fingerprint,
          });
          try {
            report.state.current = path.basename(item.src);
            if (renamed.has(item)) {
              const target = path.join(destAbs, item.destName);
              if (await exists(target)) {
                throw new SourceError(
                  "invalid",
                  `“${item.destName}” appeared in the destination. Nothing was replaced.`,
                );
              }
              await fs.rename(item.src, target);
              report.state.itemsDone += item.files.length;
              done.push(op(ctx.fingerprintOf(await fs.lstat(target))));
              continue;
            }
            const made = await copyItem(item, destAbs, {
              onBytes: (n) => {
                state.bytesDone += n;
              },
              onFile: (name) => {
                state.current = name;
              },
              onFileDone: () => {
                state.itemsDone += 1;
              },
              discard: (p) => ctx.trash(p),
              onStuck: (p) => stuck.push(p),
              signal: job.abort.signal,
              gate: job.gate,
            });
            if (mode === "copy") {
              done.push(op(made.fingerprint));
              continue;
            }
            // Moved to another drive: the copy is whole and checked, so the original can go to the bin.
            try {
              await ctx.trash(item.src);
              if (await exists(item.src)) throw new Error("still there");
              done.push(op(made.fingerprint));
            } catch {
              leftBehind.push(op(made.fingerprint));
            }
          } catch (e) {
            if (isCancel(e) || job.abort.signal.aborted) cancelled = true;
            else failure = e;
            break;
          }
        }

        const count = done.length + leftBehind.length;
        await ctx.journal
          .append(ctx.entry(id, mode, done.length > 0 ? "done" : "failed", done))
          .catch(() => {});
        if (leftBehind.length > 0) {
          // Copied but the original couldn't be moved: recorded as copies, so undo can remove them.
          await ctx.journal
            .append(ctx.entry(randomUUID(), "copy", "done", leftBehind))
            .catch(() => {});
        }

        const past = mode === "move" ? "moved" : "copied";
        const extra = [
          leftBehind.length > 0
            ? `${plural(leftBehind.length, "original", "originals")} couldn't be moved to the ${trashName} and ${leftBehind.length === 1 ? "is" : "are"} still on “${fromLabel}”.`
            : "",
          stuck.length > 0
            ? `A partly copied item couldn't be removed from “${toLabel}”: ${path.basename(stuck[0] ?? "")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");

        finished = true;
        if (failure !== null) {
          const message =
            `${describeFailure(failure)} ${verb} stopped after ${plural(count, "item", "items")}. ${extra}`.trim();
          report.finish("error", message);
          ctx.notice({ text: message, tone: "error", refresh: true });
          throw new SourceError("internal", message);
        }
        if (cancelled) {
          const message =
            `Cancelled. ${plural(count, "item", "items")} of ${plan.items.length.toLocaleString("en-US")} ${past}. ${extra}`.trim();
          report.finish("cancelled", message);
          ctx.notice({ text: message, tone: extra ? "error" : "done", refresh: true });
          return { status: "cancelled" as const, count };
        }
        const message =
          `${mode === "move" ? "Moved" : "Copied"} ${plural(count, "item", "items")} ${mode === "move" ? "to" : "into"} “${toLabel}” (${formatBytes(plan.bytes)}). ${extra}`.trim();
        report.finish("done", message);
        ctx.notice({ text: message, tone: extra ? "error" : "done", refresh: true });
        return { status: "done" as const, count };
      } catch (e) {
        // Anything thrown before the run (a refused request, a full drive) closes the panel.
        if (report && !finished) {
          report.finish("error", e instanceof SourceError ? e.message : describeFailure(e));
        }
        throw e;
      } finally {
        active = null;
      }
    },

    async trashItems(refs) {
      const job = begin();
      let report: Reporter | null = null;
      let finished = false;
      try {
        const seen = new Set<string>();
        let found: { ref: EntryRef; abs: string; name: string; volume: Volume }[] = [];
        for (const ref of refs) {
          if (ref.path === "") {
            throw new SourceError("invalid", "A whole drive can't be deleted here");
          }
          const key = `${ref.volumeId}\n${ref.path}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const at = await ctx.place(ref);
          if (at.volume.readOnly) {
            throw new SourceError(
              "denied",
              `“${at.volume.name}” is read-only, so nothing can be deleted from it`,
            );
          }
          if (!(await exists(at.abs))) continue; // already gone
          found.push({ ref, abs: at.abs, name: at.name, volume: at.volume });
        }
        found = withoutNested(found);
        const first = found[0];
        if (!first) throw new SourceError("notFound", "Those items aren't there any more");

        const shown = found.slice(0, SHOWN).map((f) => `• ${f.name}`);
        if (found.length > SHOWN) {
          shown.push(`…and ${plural(found.length - SHOWN, "more item", "more items")}`);
        }
        const approved = await ctx.confirm({
          message: `Delete ${plural(found.length, "item", "items")}?`,
          detail: [
            shown.join("\n"),
            "A folder goes with everything inside it.",
            `They are moved to the ${trashName}, not erased: open it to put them back. A drive that can't keep a ${trashName} (some network drives) refuses, and those items stay where they are.`,
          ].join("\n\n"),
          accept: "Delete",
          danger: true,
        });
        if (!approved) return { status: "cancelled" as const, count: 0 };

        const fromLabel = label(first.volume, parentRelPath(first.ref.path));
        report = startReport(job.id, "trash", fromLabel, trashName);
        job.report = report;
        report.state.itemsTotal = found.length;
        report.state.phase = "running";
        report.push();

        const id = job.id;
        await ctx.journal.append(
          ctx.entry(
            id,
            "trash",
            "planned",
            found.map((f) => ({ from: f.ref, to: null, fingerprint: null })),
          ),
        );
        const done: JournalEntry["ops"] = [];
        const refused: string[] = [];
        let cancelled = false;
        for (const item of found) {
          if (job.abort.signal.aborted) {
            cancelled = true;
            break;
          }
          report.state.current = item.name;
          try {
            await ctx.trash(item.abs);
            // Trust the disk, not the call: an item still in place wasn't deleted.
            if (await exists(item.abs)) throw new Error("still there");
            done.push({ from: item.ref, to: null, fingerprint: null });
          } catch {
            refused.push(item.name);
          }
          report.state.itemsDone += 1;
        }
        await ctx.journal
          .append(ctx.entry(id, "trash", done.length > 0 ? "done" : "failed", done))
          .catch(() => {});

        const left =
          refused.length > 0
            ? ` ${plural(refused.length, "item", "items")} couldn't be moved to the ${trashName} and ${refused.length === 1 ? "was" : "were"} left alone (${refused.slice(0, 3).join(", ")}${refused.length > 3 ? ", …" : ""}).`
            : "";
        const message = `${cancelled ? "Cancelled. " : ""}Moved ${plural(done.length, "item", "items")} to the ${trashName}.${left}`;
        finished = true;
        report.finish(
          cancelled ? "cancelled" : refused.length > 0 && done.length === 0 ? "error" : "done",
          message,
        );
        ctx.notice({ text: message, tone: refused.length > 0 ? "error" : "done", refresh: true });
        return { status: "trashed" as const, count: done.length };
      } catch (e) {
        if (report && !finished) {
          report.finish("error", e instanceof SourceError ? e.message : describeFailure(e));
        }
        throw e;
      } finally {
        active = null;
      }
    },
  };
}
