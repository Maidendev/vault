import { PANEL_IDS, PANEL_TITLES, type PanelId } from "@maiden-vault/core";
import { Eye, Info, LayoutGrid, List, PanelLeft, type LucideIcon } from "lucide-react";
import { cx } from "../util";
import { CARD_WIDTHS, MAX_SIZE_STEP } from "./sizes";

const BUTTON =
  "flex h-7 w-7 items-center justify-center rounded-control border-0 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground";

interface ThumbSizeSliderProps {
  step: number;
  onChange: (step: number) => void;
}

/** One slider from "file names only" (far left) to the biggest thumbnails (far right). */
export function ThumbSizeSlider({ step, onChange }: ThumbSizeSliderProps) {
  const label =
    step === 0
      ? "File names only"
      : `Thumbnails ${CARD_WIDTHS[step] ?? CARD_WIDTHS[1]} pixels wide`;
  return (
    <div className="flex items-center gap-1" title={label}>
      <button
        type="button"
        aria-label="File names only"
        aria-pressed={step === 0}
        onClick={() => onChange(0)}
        className={cx(BUTTON, step === 0 && "bg-selected text-selected-foreground")}
      >
        <List size={15} aria-hidden="true" />
      </button>
      <input
        type="range"
        min={0}
        max={MAX_SIZE_STEP}
        step={1}
        value={step}
        aria-label="Thumbnail size"
        aria-valuetext={label}
        data-size-slider
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-7 w-24 min-w-[56px] cursor-pointer accent-[hsl(var(--primary))] max-[420px]:w-16"
      />
      <button
        type="button"
        aria-label="Largest thumbnails"
        onClick={() => onChange(MAX_SIZE_STEP)}
        className={BUTTON}
      >
        <LayoutGrid size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

const PANEL_ICONS: Readonly<Record<PanelId, LucideIcon>> = {
  locations: PanelLeft,
  preview: Eye,
  details: Info,
};
const PANEL_KEYS: Readonly<Record<PanelId, string>> = {
  locations: "Ctrl+1",
  preview: "Ctrl+2",
  details: "Ctrl+3",
};

interface PanelTogglesProps {
  isShown: (id: PanelId) => boolean;
  onToggle: (id: PanelId) => void;
}

/** Show or hide each panel. Always here, so a hidden panel can always be brought back. */
export function PanelToggles({ isShown, onToggle }: PanelTogglesProps) {
  return (
    <div role="group" aria-label="Panels" className="flex items-center gap-0.5">
      {PANEL_IDS.map((id) => {
        const Icon = PANEL_ICONS[id];
        const shown = isShown(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={shown}
            aria-label={`${PANEL_TITLES[id]} panel`}
            title={`${shown ? "Hide" : "Show"} ${PANEL_TITLES[id]} (${PANEL_KEYS[id]})`}
            onClick={() => onToggle(id)}
            className={cx(BUTTON, shown && "text-foreground")}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
