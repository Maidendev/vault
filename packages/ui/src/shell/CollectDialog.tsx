import {
  MAX_COLLECT_ITEMS,
  MAX_NAME_BYTES,
  SourceError,
  formatBytes,
  isReservedWindowsName,
  isSafeSegment,
  sanitizeStem,
  utf8ByteLength,
  type ChosenFolder,
  type Entry,
  type EntryRef,
  type TransferMode,
} from "@maiden-vault/core";
import { FolderOpen, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, plural } from "../util";

// Collect: gather the items of a search or a selection into one new folder. This dialog
// only asks the three questions (what to call the folder, where it goes, copy or move)
// and shows what will go in. Nothing changes here: pressing Collect hands the answers to
// the main process, which lists sizes and any renamed items, asks once more, and only
// then makes the folder.

const FIELD =
  "h-8 w-full rounded-button border border-border bg-background px-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-ring disabled:opacity-50";
const LABEL = "flex flex-col gap-1 text-xs font-semibold text-muted-foreground";
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] enabled:hover:bg-accent disabled:opacity-50";

const SHOWN = 200;

/** A folder name made from what was searched for: safe characters, not too long. */
export function collectNameFrom(text: string): string {
  const name = sanitizeStem(text.replace(/\s+/g, " ").trim()).slice(0, 80).trim();
  return name === "" || isReservedWindowsName(name) ? "Collected" : name;
}

/** Null when the name can be used; otherwise what is wrong with it. */
function nameProblem(name: string): string | null {
  if (name === "") return "Type a name for the folder.";
  if (!isSafeSegment(name) || sanitizeStem(name) !== name) {
    return "A folder name can't hold \\ / : * ? \" < > | or end with a dot or a space.";
  }
  if (isReservedWindowsName(name)) return `Windows keeps the name “${name}” for itself.`;
  if (utf8ByteLength(name) > MAX_NAME_BYTES) return "That name is too long.";
  return null;
}

interface CollectDialogProps {
  entries: Entry[];
  /** The name the folder starts with (the search words, or "Collected"). */
  defaultName: string;
  /** Where the folder goes unless the person chooses elsewhere: the open folder. */
  defaultParent: ChosenFolder;
  /** The system's folder picker. */
  chooseFolder: () => Promise<ChosenFolder | null>;
  onClose: () => void;
  onCollect: (parent: EntryRef, name: string, mode: TransferMode) => void;
}

export function CollectDialog({
  entries,
  defaultName,
  defaultParent,
  chooseFolder,
  onClose,
  onCollect,
}: CollectDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(defaultName);
  const [parent, setParent] = useState<ChosenFolder>(defaultParent);
  const [mode, setMode] = useState<TransferMode>("copy");
  const [choosing, setChoosing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
  }, []);

  const trimmed = name.trim();
  const problem = nameProblem(trimmed);
  const tooMany = entries.length > MAX_COLLECT_ITEMS;
  const ready = problem === null && !tooMany && !choosing;
  const bytes = entries.reduce((sum, entry) => sum + (entry.size ?? 0), 0);
  const folders = entries.filter((entry) => entry.kind === "folder").length;

  const pick = async () => {
    setChoosing(true);
    setFailure(null);
    try {
      const chosen = await chooseFolder();
      if (chosen) setParent(chosen);
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "That folder couldn't be used.");
    } finally {
      setChoosing(false);
    }
  };

  const run = () => {
    if (ready) onCollect(parent.ref, trimmed, mode);
  };

  // Escape closes; Enter collects; Tab stays inside the dialog.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      if (event.target.type === "text") {
        event.preventDefault();
        run();
      }
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-collect-dialog
        className="flex max-h-[calc(100vh-32px)] w-[min(620px,100%)] flex-col rounded-card border border-popover-border bg-popover text-popover-foreground shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-popover-border px-4 py-3">
          <h2 id={titleId} className="m-0 text-[15px] font-bold">
            Collect into a new folder
          </h2>
          <span className="text-xs text-muted-foreground">
            {plural(entries.length, "item", "items")}
            {bytes > 0 ? ` · ${formatBytes(bytes)}${folders > 0 ? " in files" : ""}` : ""}
          </span>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
          <label className={LABEL}>
            Folder name
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              spellCheck={false}
              aria-invalid={problem !== null}
              aria-describedby={`${titleId}-name-help`}
              data-collect-name
              className={cx(FIELD, "font-mono")}
            />
            <span
              id={`${titleId}-name-help`}
              className={cx("text-[11px] font-normal", problem !== null && "text-error-text")}
            >
              {problem ?? "If a folder with this name is already there, “_2” is added."}
            </span>
          </label>

          <div className={LABEL}>
            Where it goes
            <div className="flex items-center gap-2">
              <span
                className="min-w-0 flex-1 truncate rounded-button border border-border bg-background px-2 py-1.5 font-mono text-[12px] font-normal text-foreground"
                title={parent.label}
                data-collect-parent
              >
                {parent.label}
              </span>
              <button
                type="button"
                className={BUTTON}
                onClick={() => void pick()}
                disabled={choosing}
              >
                <FolderOpen size={14} aria-hidden="true" />
                Choose…
              </button>
            </div>
          </div>

          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-xs font-semibold text-muted-foreground">
              What happens to the files
            </legend>
            <label className="flex items-start gap-2 text-[13px]">
              <input
                type="radio"
                name={`${titleId}-mode`}
                className="mt-0.5"
                checked={mode === "copy"}
                onChange={() => setMode("copy")}
              />
              <span>
                Copy them
                <span className="block text-[11px] text-muted-foreground">
                  The originals stay where they are.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[13px]">
              <input
                type="radio"
                name={`${titleId}-mode`}
                className="mt-0.5"
                checked={mode === "move"}
                onChange={() => setMode("move")}
              />
              <span>
                Move them
                <span className="block text-[11px] text-muted-foreground">
                  They leave the folders they are in now. Other apps that point at them (an edit, a
                  Maiden project) will need to be relinked.
                </span>
              </span>
            </label>
          </fieldset>

          {tooMany ? (
            <p className="m-0 rounded-button border border-error-bg bg-error-bg/40 px-3 py-2 text-xs text-error-text">
              Select {MAX_COLLECT_ITEMS.toLocaleString("en-US")} items or fewer to collect them
              together.
            </p>
          ) : (
            <ul
              className="m-0 max-h-48 list-none space-y-0.5 overflow-y-auto rounded-button border border-border bg-background p-2 font-mono text-[11.5px]"
              aria-label="Items that will be collected"
            >
              {entries.slice(0, SHOWN).map((entry) => (
                <li key={entry.ref.path} className="truncate" title={entry.ref.path}>
                  {entry.name}
                </li>
              ))}
              {entries.length > SHOWN && (
                <li className="font-sans text-muted-foreground">
                  …and {(entries.length - SHOWN).toLocaleString("en-US")} more
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-popover-border px-4 py-3">
          <p className="m-0 min-w-0 flex-1 basis-[200px] text-xs text-muted-foreground">
            {failure ? (
              <span className="text-error-text">{failure}</span>
            ) : (
              "You'll see the sizes and confirm once more before anything changes. Files are never replaced, and File ▸ Undo Last File Change takes it back."
            )}
          </p>
          <button type="button" className={BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={run}
            disabled={!ready}
            data-collect-confirm
            className="inline-flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground enabled:hover:brightness-110 disabled:opacity-50"
          >
            {mode === "move" ? "Move" : "Copy"} {plural(entries.length, "item", "items")}…
          </button>
        </div>
      </div>
    </div>
  );
}
