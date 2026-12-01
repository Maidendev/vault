/**
 * The thumbnail slider's steps. Step 0 is the list (file names only, one line
 * each); every other step is how wide a card is asked to be, in pixels. Cards
 * then stretch a little to fill the row, so the picture is never cut short.
 */
export const CARD_WIDTHS = [0, 88, 112, 140, 172, 212, 260, 320, 400, 500] as const;

export const MAX_SIZE_STEP = CARD_WIDTHS.length - 1;
export const DEFAULT_SIZE_STEP = 5;

export function clampStep(step: number): number {
  return Math.min(MAX_SIZE_STEP, Math.max(0, Math.round(step)));
}

/** A step read back from storage; anything unreadable gives the default. */
export function parseStep(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? clampStep(raw) : DEFAULT_SIZE_STEP;
}
