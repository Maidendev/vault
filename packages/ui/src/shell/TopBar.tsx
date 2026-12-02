import { ChevronLeft, ChevronRight, PencilLine, Search, X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import lockup from "../assets/maiden-lockup.png";

interface TopBarProps {
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  /** The path of the folder on show. */
  breadcrumb: ReactNode;
  /** The search box: what's typed, whether there's a folder to search in, and the input (for Ctrl+F). */
  search: {
    value: string;
    onChange: (value: string) => void;
    enabled: boolean;
    inputRef: RefObject<HTMLInputElement>;
  };
  /** Batch rename of what's selected; off when nothing is. */
  canBatchRename: boolean;
  onBatchRename: () => void;
}

const NAV_BUTTON =
  "flex h-[30px] w-[30px] items-center justify-center rounded-control border border-border bg-raised enabled:hover:bg-accent";
const BAR_BUTTON =
  "flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 enabled:hover:bg-accent disabled:opacity-50";

export function TopBar({
  canBack,
  canForward,
  onBack,
  onForward,
  breadcrumb,
  search,
  canBatchRename,
  onBatchRename,
}: TopBarProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-card-border bg-card px-4 py-2.5 max-[560px]:gap-x-2.5 max-[560px]:px-2.5">
      <div className="flex items-center gap-2.5">
        <img src={lockup} alt="Maiden" className="block h-[22px] w-auto" />
        <span className="rounded border border-primary-border/70 px-2 py-[3px] text-xs font-semibold uppercase tracking-[0.12em] text-primary-text">
          Vault
        </span>
      </div>

      <div className="flex gap-1">
        <button
          type="button"
          aria-label="Back"
          className={NAV_BUTTON}
          disabled={!canBack}
          onClick={onBack}
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          className={NAV_BUTTON}
          disabled={!canForward}
          onClick={onForward}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="min-w-0 flex-1 basis-[160px]">{breadcrumb}</div>

      {/* The search box and the button step aside in narrow windows; Ctrl+F and F2 still work. */}
      <label
        className="flex h-8 min-w-[140px] flex-[0_1_280px] items-center gap-2 rounded-button border border-border bg-raised px-2.5 focus-within:border-ring max-[640px]:hidden"
        title={
          search.enabled
            ? "Search this folder and the folders inside it (Ctrl+F)"
            : "Open a folder to search in it"
        }
      >
        <Search size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          ref={search.inputRef}
          type="search"
          aria-label="Search"
          placeholder="Search names in this folder"
          value={search.value}
          disabled={!search.enabled}
          onChange={(event) => search.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && search.value !== "") {
              event.preventDefault();
              search.onChange("");
            }
          }}
          className="w-full border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
        {search.value !== "" && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              search.onChange("");
              search.inputRef.current?.focus();
            }}
            className="flex shrink-0 items-center rounded-control p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </label>

      <div className="flex flex-wrap gap-2 max-[900px]:hidden">
        <button
          type="button"
          className={BAR_BUTTON}
          disabled={!canBatchRename}
          onClick={onBatchRename}
          title={
            canBatchRename
              ? "Rename the selected items (F2)"
              : "Select the files or folders you want to rename"
          }
        >
          <PencilLine size={14} aria-hidden="true" />
          Batch rename
        </button>
      </div>
    </header>
  );
}
