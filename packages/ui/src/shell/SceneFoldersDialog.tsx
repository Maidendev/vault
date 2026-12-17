import {
  DEFAULT_SCENE_FOLDER_TEMPLATE,
  SourceError,
  checkSceneFolderTemplate,
  type ChosenFolder,
  type EntryRef,
  type SceneFolderPlan,
  type SceneFoldersPreview,
  type SceneFoldersResult,
} from "@maiden-vault/core";
import { FolderOpen, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, plural } from "../util";

// Scene folders from a script. The dialog asks where the folders go and how they are
// named, and shows the list the main process worked out: one row per scene, and whether
// its folder would be made, is already there, or can't be made. The list is the plan.
// Pressing Create sends that same list back; the main process works it out again and
// refuses if the script or the folder changed in between.

const FIELD =
  "h-8 w-full rounded-button border border-border bg-background px-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-ring disabled:opacity-50";
const LABEL = "flex flex-col gap-1 text-xs font-semibold text-muted-foreground";
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] enabled:hover:bg-accent disabled:opacity-50";

const PLAN_DELAY_MS = 250;

const PATTERNS: readonly { label: string; value: string }[] = [
  { label: "014 INT. OFFICE - DAY", value: DEFAULT_SCENE_FOLDER_TEMPLATE },
  { label: "Sc014 OFFICE", value: "Sc{number:3} {location}" },
  { label: "014_OFFICE_DAY", value: "{number:3}_{location}_{time}" },
];

interface SceneFoldersDialogProps {
  /** The script's file name, for the title. */
  scriptName: string;
  /** Where the folders go unless the person chooses elsewhere: the script's own folder. */
  defaultParent: ChosenFolder;
  chooseFolder: () => Promise<ChosenFolder | null>;
  /** Works out the list. Changes nothing. */
  plan: (parent: EntryRef, template: string) => Promise<SceneFoldersPreview>;
  /** Makes the folders of a list the person has read. */
  apply: (template: string, plan: SceneFolderPlan) => Promise<SceneFoldersResult>;
  onClose: () => void;
  onDone: (parent: EntryRef) => void;
}

export function SceneFoldersDialog({
  scriptName,
  defaultParent,
  chooseFolder,
  plan,
  apply,
  onClose,
  onDone,
}: SceneFoldersDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const templateRef = useRef<HTMLInputElement>(null);
  const [template, setTemplate] = useState(DEFAULT_SCENE_FOLDER_TEMPLATE);
  const [parent, setParent] = useState<ChosenFolder>(defaultParent);
  const [preview, setPreview] = useState<SceneFoldersPreview | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"planning" | "choosing" | "making" | null>("planning");

  useEffect(() => {
    templateRef.current?.focus();
  }, []);

  const problem = checkSceneFolderTemplate(template);

  // The list is made again whenever the pattern or the place changes; an answer to an
  // older question is dropped.
  const planRef = useRef(plan);
  planRef.current = plan;
  useEffect(() => {
    if (problem !== null) {
      setPreview(null);
      setBusy(null);
      return;
    }
    let current = true;
    setBusy("planning");
    setFailure(null);
    const timer = window.setTimeout(() => {
      planRef.current(parent.ref, template).then(
        (next) => {
          if (!current) return;
          setPreview(next);
          setBusy(null);
        },
        (e: unknown) => {
          if (!current) return;
          setPreview(null);
          setFailure(e instanceof SourceError ? e.message : "The script couldn't be read.");
          setBusy(null);
        },
      );
    }, PLAN_DELAY_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [parent, template, problem]);

  const rows = preview?.plan.rows ?? [];
  const toMake = rows.filter((row) => row.status === "create").length;
  const there = rows.filter((row) => row.status === "exists").length;
  const blocked = rows.filter((row) => row.status === "invalid").length;
  const ready = preview !== null && busy === null && problem === null && toMake + there > 0;

  const pick = async () => {
    setBusy("choosing");
    setFailure(null);
    try {
      const chosen = await chooseFolder();
      if (chosen) setParent(chosen);
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "That folder couldn't be used.");
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!ready || preview === null) return;
    setBusy("making");
    setFailure(null);
    try {
      await apply(template, preview.plan);
      onDone(preview.plan.parent);
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "The folders couldn't be made.");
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
        data-scene-folders-dialog
        className="flex max-h-[calc(100vh-32px)] w-[min(680px,100%)] flex-col rounded-card border border-popover-border bg-popover text-popover-foreground shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-popover-border px-4 py-3">
          <h2 id={titleId} className="m-0 shrink-0 whitespace-nowrap text-[15px] font-bold">
            Scene folders from a script
          </h2>
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
            {preview?.title ? `${preview.title} · ` : ""}
            {scriptName}
          </span>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4">
          <div className={LABEL}>
            Where the folders go
            <div className="flex items-center gap-2">
              <span
                className="min-w-0 flex-1 truncate rounded-button border border-border bg-background px-2 py-1.5 font-mono text-[12px] font-normal text-foreground"
                title={parent.label}
                data-scene-folders-parent
              >
                {parent.label}
              </span>
              <button
                type="button"
                className={BUTTON}
                onClick={() => void pick()}
                disabled={busy === "choosing" || busy === "making"}
              >
                <FolderOpen size={14} aria-hidden="true" />
                Choose…
              </button>
            </div>
          </div>

          <label className={LABEL}>
            How each folder is named
            <input
              ref={templateRef}
              type="text"
              value={template}
              onChange={(event) => setTemplate(event.target.value)}
              spellCheck={false}
              aria-invalid={problem !== null}
              aria-describedby={`${titleId}-pattern-help`}
              data-scene-folders-template
              className={cx(FIELD, "font-mono")}
            />
            <span
              id={`${titleId}-pattern-help`}
              className={cx("text-[11px] font-normal", problem !== null && "text-error-text")}
            >
              {problem ?? (
                <>
                  Use <span className="font-mono">{"{number}"}</span>,{" "}
                  <span className="font-mono">{"{number:3}"}</span> (014),{" "}
                  <span className="font-mono">{"{heading}"}</span>,{" "}
                  <span className="font-mono">{"{location}"}</span>,{" "}
                  <span className="font-mono">{"{time}"}</span> and{" "}
                  <span className="font-mono">{"{setting}"}</span> (INT or EXT).
                </>
              )}
            </span>
            <span className="flex flex-wrap gap-1.5 pt-0.5">
              {PATTERNS.map((pattern) => (
                <button
                  key={pattern.value}
                  type="button"
                  onClick={() => setTemplate(pattern.value)}
                  aria-pressed={template === pattern.value}
                  className={cx(
                    "rounded-control border px-2 py-0.5 font-mono text-[11px] font-normal",
                    template === pattern.value
                      ? "border-ring bg-accent text-foreground"
                      : "border-border bg-raised text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {pattern.label}
                </button>
              ))}
            </span>
          </label>

          {preview && preview.warnings.length > 0 && (
            <ul className="m-0 list-none space-y-0.5 rounded-button border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-2 text-xs font-semibold text-muted-foreground">
              <span>What will be made</span>
              <span className="font-normal" aria-live="polite">
                {busy === "planning"
                  ? "Reading the script…"
                  : preview
                    ? [
                        plural(preview.sceneCount, "scene", "scenes"),
                        `${toMake.toLocaleString("en-US")} new`,
                        there > 0 ? `${there.toLocaleString("en-US")} already there` : "",
                        blocked > 0 ? `${blocked.toLocaleString("en-US")} can't be made` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : ""}
              </span>
            </div>
            <ul
              className="m-0 h-56 list-none overflow-y-auto rounded-button border border-border bg-background p-1.5 text-[12px]"
              aria-label="Scene folders"
              data-scene-folders-rows
            >
              {rows.length === 0 && busy !== "planning" && (
                <li className="px-1.5 py-1 text-muted-foreground">
                  {preview ? "No scenes were found in this script." : "Nothing to show yet."}
                </li>
              )}
              {rows.map((row) => (
                <li
                  key={row.sceneIndex}
                  className="flex items-baseline gap-2 rounded-control px-1.5 py-0.5"
                >
                  <span
                    className={cx(
                      "min-w-0 flex-1 truncate font-mono",
                      row.status === "invalid" && "text-muted-foreground line-through",
                    )}
                    title={row.name}
                  >
                    {row.name === "" ? "(no name)" : row.name}
                  </span>
                  <span
                    className={cx(
                      "shrink-0 text-[11px]",
                      row.status === "invalid" ? "text-error-text" : "text-muted-foreground",
                    )}
                  >
                    {row.status === "create"
                      ? "New"
                      : row.status === "exists"
                        ? "Already there"
                        : (row.reason ?? "Can't be made")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-popover-border px-4 py-3">
          <p className="m-0 min-w-0 flex-1 basis-[200px] text-xs text-muted-foreground">
            {failure ? (
              <span className="text-error-text">{failure}</span>
            ) : (
              "Only folders are made; no file is touched. The script is then attached to this folder, so shots can be sorted into the scenes. File ▸ Undo Last File Change takes the empty folders back."
            )}
          </p>
          <button type="button" className={BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={!ready}
            data-scene-folders-confirm
            className="inline-flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground enabled:hover:brightness-110 disabled:opacity-50"
          >
            {busy === "making"
              ? "Making folders…"
              : toMake > 0
                ? `Create ${plural(toMake, "folder", "folders")}`
                : "Attach the script"}
          </button>
        </div>
      </div>
    </div>
  );
}
