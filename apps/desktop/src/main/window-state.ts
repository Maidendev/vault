import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

// Where the window was, so the app opens the way it was left. No Electron imports:
// the file reading, checking and the "is it still on a screen" test are plain code
// and are tested. The window itself is handled in window.ts.

export const MIN_WINDOW_WIDTH = 340;
export const MIN_WINDOW_HEIGHT = 320;

const windowStateSchema = z.object({
  version: z.literal(1),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().min(MIN_WINDOW_WIDTH).max(20_000),
  height: z.number().int().min(MIN_WINDOW_HEIGHT).max(20_000),
  maximized: z.boolean(),
});

export type WindowState = Omit<z.infer<typeof windowStateSchema>, "version">;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How much of the window must be on a screen for it to be reachable (title bar and a handle). */
const MIN_VISIBLE_WIDTH = 120;
const MIN_VISIBLE_HEIGHT = 60;

/** The saved state, or null when there is none or it can't be trusted. Never throws. */
export function loadWindowState(file: string): WindowState | null {
  try {
    const parsed = windowStateSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    if (!parsed.success) return null;
    const { x, y, width, height, maximized } = parsed.data;
    return { x, y, width, height, maximized };
  } catch {
    return null;
  }
}

/** Writes through a temporary file so a crash never leaves half a file. Never throws. */
export function saveWindowState(file: string, state: WindowState): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ version: 1, ...state }), "utf8");
    fs.renameSync(temp, file);
  } catch {
    // The window just opens at its default size next time.
  }
}

const overlap = (a: Rect, b: Rect) => {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { width, height };
};

/**
 * Whether the saved place can still be reached: enough of it must lie on one of
 * the screens that are connected now. A monitor that was unplugged since would
 * otherwise leave the window off screen.
 */
export function isOnScreen(state: Rect, workAreas: readonly Rect[]): boolean {
  return workAreas.some((area) => {
    const o = overlap(state, area);
    return o.width >= MIN_VISIBLE_WIDTH && o.height >= MIN_VISIBLE_HEIGHT;
  });
}
