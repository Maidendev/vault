import { ChevronLeft, ChevronRight, PencilLine, Play, Search } from "lucide-react";
import type { ReactNode } from "react";
import lockup from "../assets/maiden-lockup.png";

interface TopBarProps {
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  /** The path of the folder on show. */
  breadcrumb: ReactNode;
}

const NAV_BUTTON =
  "flex h-[30px] w-[30px] items-center justify-center rounded-control border border-border bg-raised enabled:hover:bg-accent";
const BAR_BUTTON =
  "flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 enabled:hover:bg-accent";
const LATER = "Not built yet";

export function TopBar({ canBack, canForward, onBack, onForward, breadcrumb }: TopBarProps) {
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

      {/* The search box and the buttons below are placeholders until their phases; they step aside in narrow windows. */}
      <label
        className="flex h-8 min-w-[140px] flex-[0_1_280px] items-center gap-2 rounded-button border border-border bg-raised px-2.5 max-[640px]:hidden"
        title={LATER}
      >
        <Search size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search"
          placeholder="Search names, notes, metadata"
          disabled
          className="w-full border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
        />
      </label>

      <div className="flex flex-wrap gap-2 max-[900px]:hidden">
        <button type="button" className={BAR_BUTTON} disabled title={LATER}>
          <PencilLine size={14} aria-hidden="true" />
          Batch rename
        </button>
        <button type="button" className={BAR_BUTTON} disabled title={LATER}>
          Review
        </button>
        <button
          type="button"
          disabled
          title={LATER}
          className="flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 font-semibold text-primary-foreground"
        >
          <Play size={14} fill="currentColor" aria-hidden="true" />
          Open in MaidenPlayer
        </button>
      </div>
    </header>
  );
}
