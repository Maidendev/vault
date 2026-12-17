import {
  SourceError,
  baseName,
  type EntryRef,
  type SceneSortPreview,
  type SceneSortResult,
} from "@maiden-vault/core";
import { ArrowRight, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cx, plural } from "../util";

// Sorting shots into scene folders. The main process proposes a folder for each file and
// says why; this dialog is where a person reads that and decides. Sure and likely matches
// start ticked, guesses start unticked. Only ticked rows are sent back, and the main
// process checks each one against a fresh plan before it moves anything.

const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] enabled:hover:bg-accent disabled:opacity-50";

const CONFIDENCE_LABEL = { exact: "Sure", likely: "Likely", possible: "Guess" } as const;

interface SceneSortDialogProps {
  /** The folder with the script attached, as the person knows it. */
  parentLabel: string;
  /** Works out the list. Changes nothing. */
  plan: () => Promise<SceneSortPreview>;
  /** Moves the ticked rows. */
  apply: (moves: { item: EntryRef; folder: string }[]) => Promise<SceneSortResult>;
  onClose: () => void;
  onDone: () => void;
}

export function SceneSortDialog({
  parentLabel,
  plan,
  apply,
  onClose,
  onDone,
}: SceneSortDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<SceneSortPreview | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"planning" | "moving" | null>("planning");

  const planRef = useRef(plan);
  planRef.current = plan;
  useEffect(() => {
    closeRef.current?.focus();
    let current = true;
    planRef.current().then(
      (next) => {
        if (!current) return;
        setPreview(next);
        setTicked(
          new Set(next.moves.filter((m) => m.confidence !== "possible").map((m) => m.item.path)),
        );
        setBusy(null);
      },
      (e: unknown) => {
        if (!current) return;
        setFailure(e instanceof SourceError ? e.message : "The files couldn't be looked at.");
        setBusy(null);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const moves = useMemo(() => preview?.moves ?? [], [preview]);
  const unplaced = preview?.unplaced ?? [];
  const chosen = moves.filter((m) => ticked.has(m.item.path));
  const guesses = moves.filter((m) => m.confidence === "possible").length;
  const ready = busy === null && chosen.length > 0;

  const toggle = (path: string) =>
    setTicked((before) => {
      const next = new Set(before);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const allTicked = moves.length > 0 && chosen.length === moves.length;

  const run = async () => {
    if (!ready) return;
    setBusy("moving");
    setFailure(null);
    try {
      await apply(chosen.map((m) => ({ item: m.item, folder: m.folder })));
      onDone();
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "The files couldn't be moved.");
      setBusy(null);
    }
  };

  // Escape closes; Tab stays inside the dialog.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), summary, [tabindex]:not([tabindex="-1"])',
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
        data-scene-sort-dialog
        className="flex max-h-[calc(100vh-32px)] w-[min(820px,100%)] flex-col rounded-card border border-popover-border bg-popover text-popover-foreground shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-popover-border px-4 py-3">
          <h2 id={titleId} className="m-0 shrink-0 whitespace-nowrap text-[15px] font-bold">
            Sort into scene folders
          </h2>
          <span
            className="min-w-0 truncate font-mono text-xs text-muted-foreground"
            title={parentLabel}
          >
            {parentLabel}
          </span>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span aria-live="polite">
              {busy === "planning"
                ? "Looking at the files…"
                : preview
                  ? [
                      `${plural(moves.length, "file has", "files have")} a scene`,
                      guesses > 0 ? `${plural(guesses, "guess", "guesses")} left unticked` : "",
                      unplaced.length > 0
                        ? `${plural(unplaced.length, "file", "files")} left out`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : ""}
            </span>
            {moves.length > 0 && (
              <button
                type="button"
                className="ml-auto text-xs text-muted-foreground underline hover:text-foreground"
                onClick={() =>
                  setTicked(allTicked ? new Set() : new Set(moves.map((m) => m.item.path)))
                }
              >
                {allTicked ? "Untick all" : "Tick all"}
              </button>
            )}
          </div>

          {preview && preview.missingFolders > 0 && (
            <p className="m-0 rounded-button border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
              {plural(preview.missingFolders, "scene has", "scenes have")} no folder yet, so nothing
              can be sorted into {preview.missingFolders === 1 ? "it" : "them"}. Right-click the
              script and make the scene folders again to add{" "}
              {preview.missingFolders === 1 ? "it" : "them"}.
            </p>
          )}

          <ul
            className="m-0 max-h-80 min-h-24 list-none overflow-y-auto rounded-button border border-border bg-background p-1.5 text-[12px]"
            aria-label="Files and the scene folder each would move into"
            data-scene-sort-rows
          >
            {moves.length === 0 && busy !== "planning" && (
              <li className="px-1.5 py-1 text-muted-foreground">
                {preview
                  ? "No file here could be matched to a scene. Vault reads scene numbers from file names, such as “Sc014_T03” or “14A-3”."
                  : "Nothing to show."}
              </li>
            )}
            {moves.map((move) => {
              const name = baseName(move.item.path);
              const on = ticked.has(move.item.path);
              return (
                <li key={move.item.path}>
                  <label
                    className={cx(
                      "grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-control px-1.5 py-1 hover:bg-accent",
                      !on && "opacity-60",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="self-center"
                      checked={on}
                      onChange={() => toggle(move.item.path)}
                      disabled={busy === "moving"}
                    />
                    <span className="truncate font-mono" title={move.item.path}>
                      {name}
                    </span>
                    <ArrowRight
                      size={12}
                      aria-label="moves into"
                      className="self-center text-muted-foreground"
                    />
                    <span className="truncate font-mono" title={move.folder}>
                      {move.folder}
                    </span>
                    <span
                      className={cx(
                        "rounded-control border px-1.5 text-[10.5px]",
                        move.confidence === "possible"
                          ? "border-border text-muted-foreground"
                          : "border-border text-foreground",
                      )}
                    >
                      {CONFIDENCE_LABEL[move.confidence]}
                    </span>
                    <span className="col-span-4 col-start-2 truncate text-[11px] text-muted-foreground">
                      {move.why}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          {unplaced.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none">
                {plural(unplaced.length, "file stays", "files stay")} where{" "}
                {unplaced.length === 1 ? "it is" : "they are"}
              </summary>
              <ul className="m-0 mt-1.5 max-h-40 list-none space-y-0.5 overflow-y-auto rounded-button border border-border bg-background p-2">
                {unplaced.map((row) => (
                  <li key={row.item.path} className="flex items-baseline gap-2">
                    <span
                      className="min-w-0 shrink truncate font-mono text-foreground"
                      title={row.item.path}
                    >
                      {baseName(row.item.path)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{row.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-popover-border px-4 py-3">
          <p className="m-0 min-w-0 flex-1 basis-[200px] text-xs text-muted-foreground">
            {failure ? (
              <span className="text-error-text">{failure}</span>
            ) : (
              "Only ticked files move. Nothing is replaced: a taken name gets “_2”. File ▸ Undo Last File Change puts them back."
            )}
          </p>
          <button type="button" className={BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={!ready}
            data-scene-sort-confirm
            className="inline-flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground enabled:hover:brightness-110 disabled:opacity-50"
          >
            {busy === "moving" ? "Moving…" : `Move ${plural(chosen.length, "file", "files")}`}
          </button>
        </div>
      </div>
    </div>
  );
}
