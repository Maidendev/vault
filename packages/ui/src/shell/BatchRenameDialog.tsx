import {
  MAX_ITEMS_PER_ACTION,
  SourceError,
  joinRelPath,
  parentRelPath,
  type Entry,
  type RenamePlanRow,
  type RenameRule,
  type Source,
} from "@maiden-vault/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useDebounced } from "../useDebounced";
import { cx, plural } from "../util";

// Batch rename. The person says what the names should become; the app shows every
// old and new name (the plan), and only when they press Rename does anything change
// on disk. Planning is the Source's job (clashes are checked against the real
// folder), and the change is journaled so File > Undo Last File Change can reverse it.

interface BatchRenameDialogProps {
  source: Source;
  /** What to rename, in the order shown in the Files area. */
  entries: Entry[];
  onClose: () => void;
  /** The rename happened; these are the new paths of the items that changed. */
  onDone: (renamedPaths: string[]) => void;
}

const FIELD =
  "h-8 w-full rounded-button border border-border bg-background px-2 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-ring disabled:opacity-50";
const LABEL = "flex flex-col gap-1 text-xs font-semibold text-muted-foreground";
const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] enabled:hover:bg-accent disabled:opacity-50";
const CHIP =
  "rounded-control border border-border bg-raised px-2 py-0.5 font-mono text-[11px] hover:bg-accent";

const isChange = (row: RenamePlanRow) => row.status === "ok" || row.status === "clashResolved";

function PlanTable({ rows }: { rows: RenamePlanRow[] }) {
  return (
    <ul
      aria-label="What will be renamed"
      className="m-0 list-none divide-y divide-card-border rounded-button border border-card-border p-0"
    >
      {rows.map((row) => (
        <li
          key={`${row.item.volumeId}:${row.item.path}`}
          className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 px-2.5 py-1.5"
        >
          <span
            className={cx(
              "truncate font-mono text-xs",
              row.status === "unchanged" || row.status === "invalid"
                ? "text-muted-foreground"
                : "text-foreground",
            )}
            title={row.from}
          >
            {row.from}
          </span>
          <ArrowRight size={13} className="text-muted-foreground" aria-hidden="true" />
          <span
            className={cx(
              "truncate font-mono text-xs",
              row.status === "ok" && "text-foreground",
              row.status === "clashResolved" && "text-warning-text",
              row.status === "unchanged" && "text-muted-foreground",
              row.status === "invalid" && "text-error-text",
            )}
            title={row.to}
          >
            {row.to}
          </span>
          {row.reason && row.status !== "unchanged" && (
            <span
              className={cx(
                "col-span-3 text-[11px]",
                row.status === "invalid" ? "text-error-text" : "text-warning-text",
              )}
            >
              {row.reason}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function BatchRenameDialog({ source, entries, onClose, onDone }: BatchRenameDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const templateRef = useRef<HTMLInputElement>(null);

  const [template, setTemplate] = useState("{original}");
  const [counterStart, setCounterStart] = useState("1");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [regex, setRegex] = useState(false);
  const [caseMode, setCaseMode] = useState<RenameRule["case"]>("keep");
  const [spaces, setSpaces] = useState<RenameRule["spaces"]>("keep");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const rule = useMemo<RenameRule>(() => {
    const start = Number.parseInt(counterStart, 10);
    return {
      template,
      case: caseMode,
      spaces,
      counterStart: Number.isFinite(start) && start >= 0 ? start : 1,
      find: find === "" ? null : find,
      replace: find === "" ? null : replace,
      regex,
      onDisk: true,
    };
  }, [template, counterStart, find, replace, regex, caseMode, spaces]);
  const debounced = useDebounced(rule, 200);
  const settled = debounced === rule || JSON.stringify(debounced) === JSON.stringify(rule);

  const refs = useMemo(() => entries.map((entry) => entry.ref), [entries]);
  const tooMany = entries.length > MAX_ITEMS_PER_ACTION;
  const hasTemplate = template.trim() !== "";
  const plan = useQuery({
    queryKey: ["renamePlan", source.id, refs.map((ref) => ref.path), debounced],
    queryFn: () => source.planRename(refs, debounced),
    enabled: !tooMany && debounced.template.trim() !== "",
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
  });

  // Starts with the name field ready to type in.
  useEffect(() => {
    templateRef.current?.focus();
    templateRef.current?.select();
  }, []);

  const rows = plan.data?.rows ?? [];
  const changes = rows.filter(isChange);
  const clashes = rows.filter((row) => row.status === "clashResolved").length;
  const unchanged = rows.filter((row) => row.status === "unchanged").length;
  const invalid = rows.filter((row) => row.status === "invalid").length;
  const ready =
    !tooMany &&
    hasTemplate &&
    settled &&
    plan.isSuccess &&
    !plan.isFetching &&
    changes.length > 0 &&
    !busy;

  const planError = plan.isError
    ? plan.error instanceof SourceError
      ? plan.error.message
      : "The new names couldn't be worked out."
    : null;

  const run = async () => {
    if (!plan.data || !ready) return;
    setBusy(true);
    setFailure(null);
    try {
      await source.apply(plan.data);
      onDone(changes.map((row) => joinRelPath(parentRelPath(row.item.path), row.to)));
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "The rename didn't happen.");
      setBusy(false);
    }
  };

  // Escape closes (not while renaming); Tab stays inside the dialog.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && !busy) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void run();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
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

  const addToken = (token: string) => {
    setTemplate((current) => current + token);
    templateRef.current?.focus();
  };

  const summary = [
    changes.length > 0 ? `${plural(changes.length, "item", "items")} will be renamed` : null,
    clashes > 0 ? `${plural(clashes, "name", "names")} already taken, so a suffix was added` : null,
    unchanged > 0 ? `${unchanged.toLocaleString("en-US")} unchanged` : null,
    invalid > 0 ? `${invalid.toLocaleString("en-US")} can't be renamed` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[calc(100vh-32px)] w-[min(900px,100%)] flex-col rounded-card border border-popover-border bg-popover text-popover-foreground shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-popover-border px-4 py-3">
          <h2 id={titleId} className="m-0 text-[15px] font-bold">
            Batch rename
          </h2>
          <span className="text-xs text-muted-foreground">
            {plural(entries.length, "item", "items")} selected
          </span>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            disabled={busy}
            className="ml-auto flex h-7 w-7 items-center justify-center rounded-control text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground disabled:opacity-50"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[290px_minmax(0,1fr)] gap-5 overflow-y-auto p-4 max-[760px]:grid-cols-1">
          <div className="flex flex-col gap-3.5">
            <label className={LABEL}>
              New name
              <input
                ref={templateRef}
                value={template}
                onChange={(event) => setTemplate(event.target.value)}
                spellCheck={false}
                aria-describedby={`${titleId}-template-help`}
                className={cx(FIELD, "font-mono")}
              />
            </label>
            <div className="-mt-2 flex flex-col gap-1.5">
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={CHIP} onClick={() => addToken("{original}")}>
                  {"{original}"}
                </button>
                <button type="button" className={CHIP} onClick={() => addToken("{counter:3}")}>
                  {"{counter:3}"}
                </button>
              </div>
              <p id={`${titleId}-template-help`} className="m-0 text-[11px] text-muted-foreground">
                <span className="font-mono">{"{original}"}</span> keeps the current name.{" "}
                <span className="font-mono">{"{counter:3}"}</span> numbers the items 001, 002 and so
                on. The file extension is always kept.
              </p>
            </div>

            <label className={LABEL}>
              Start numbering at
              <input
                type="number"
                min={0}
                value={counterStart}
                onChange={(event) => setCounterStart(event.target.value)}
                className={cx(FIELD, "w-24")}
              />
            </label>

            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 p-0 text-xs font-semibold text-muted-foreground">
                Find and replace
              </legend>
              <input
                aria-label="Find"
                placeholder="Find"
                value={find}
                onChange={(event) => setFind(event.target.value)}
                spellCheck={false}
                className={cx(FIELD, "font-mono")}
              />
              <input
                aria-label="Replace with"
                placeholder="Replace with"
                value={replace}
                disabled={find === ""}
                onChange={(event) => setReplace(event.target.value)}
                spellCheck={false}
                className={cx(FIELD, "font-mono")}
              />
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={regex}
                  onChange={(event) => setRegex(event.target.checked)}
                />
                Find is a regular expression
              </label>
            </fieldset>

            <div className="grid grid-cols-2 gap-3">
              <label className={LABEL}>
                Letters
                <select
                  value={caseMode}
                  onChange={(event) => setCaseMode(event.target.value as RenameRule["case"])}
                  className={FIELD}
                >
                  <option value="keep">Keep as they are</option>
                  <option value="upper">UPPERCASE</option>
                  <option value="lower">lowercase</option>
                </select>
              </label>
              <label className={LABEL}>
                Spaces
                <select
                  value={spaces}
                  onChange={(event) => setSpaces(event.target.value as RenameRule["spaces"])}
                  className={FIELD}
                >
                  <option value="keep">Keep</option>
                  <option value="underscore">Underscore _</option>
                  <option value="hyphen">Hyphen -</option>
                </select>
              </label>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="text-xs text-muted-foreground" role="status" aria-live="polite">
              {tooMany
                ? `Select ${MAX_ITEMS_PER_ACTION.toLocaleString("en-US")} items or fewer to rename them together.`
                : !hasTemplate
                  ? "Type a name to see what the items would be called."
                  : planError
                    ? ""
                    : plan.isPending
                      ? "Working out the new names…"
                      : summary || "Nothing would change."}
            </div>
            {planError && (
              <p className="m-0 rounded-button border border-error-bg bg-error-bg/40 px-3 py-2 text-xs text-error-text">
                {planError}
              </p>
            )}
            {rows.length > 0 && !tooMany && hasTemplate && <PlanTable rows={rows} />}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-popover-border px-4 py-3">
          <p className="m-0 min-w-0 flex-1 basis-[200px] text-xs text-muted-foreground">
            {failure ? (
              <span className="text-error-text">{failure}</span>
            ) : (
              "Nothing changes until you press Rename. Files are never replaced, and File ▸ Undo Last File Change puts the names back."
            )}
          </p>
          <button type="button" className={BUTTON} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={!ready}
            data-rename-confirm
            className="inline-flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground enabled:hover:brightness-110 disabled:opacity-50"
          >
            {busy
              ? "Renaming…"
              : changes.length > 0
                ? `Rename ${plural(changes.length, "item", "items")}`
                : "Rename"}
          </button>
        </div>
      </div>
    </div>
  );
}
