import { z } from "zod";
import { isCanonicalRelPath } from "../paths";

// The native menu bar lives in the desktop main process; the app's state lives
// in the page. Two messages join them, both parsed on arrival:
//   main → page   a command the person chose (a menu item or its shortcut)
//   page → main   what is on screen now, so the menu can grey out and tick items

export const SIMPLE_MENU_COMMANDS = [
  "go.back",
  "go.forward",
  "go.up",
  "view.refresh",
  "view.thumbs.larger",
  "view.thumbs.smaller",
  "view.mode.grid",
  "view.mode.list",
  "view.hidden.toggle",
  "panel.locations.toggle",
  "panel.preview.toggle",
  "panel.details.toggle",
  "layout.reset",
  "layout.previewBelow",
  "file.open",
  "file.pin.toggle",
  "file.reveal",
  "file.copyPath",
  "file.compress",
  "file.cut",
  "file.copy",
  "file.paste",
  "file.delete",
] as const;
export type SimpleMenuCommand = (typeof SIMPLE_MENU_COMMANDS)[number];

export const menuCommandSchema = z.union([
  z.object({
    id: z.literal("openLocation"),
    volumeId: z.string().min(1).max(400),
    path: z.string().max(8192).refine(isCanonicalRelPath),
  }),
  z.object({ id: z.enum(SIMPLE_MENU_COMMANDS) }),
]);
export type MenuCommand = z.infer<typeof menuCommandSchema>;

export const menuStateSchema = z.object({
  canBack: z.boolean(),
  canForward: z.boolean(),
  /** A folder is open and it isn't the top of its drive. */
  canUp: z.boolean(),
  hasFolder: z.boolean(),
  hasSelection: z.boolean(),
  selectionIsFolder: z.boolean(),
  /** Items have been cut or copied and a folder is open to put them in. */
  canPaste: z.boolean(),
  /** Whether the folder File ▸ Pin acts on is already a favorite. */
  pinned: z.boolean(),
  /** There is a folder File ▸ Pin can act on. */
  canPin: z.boolean(),
  mode: z.enum(["grid", "list"]),
  canLarger: z.boolean(),
  canSmaller: z.boolean(),
  showHidden: z.boolean(),
  /** Which panels are on show. */
  panels: z.object({ locations: z.boolean(), preview: z.boolean(), details: z.boolean() }),
});
export type MenuState = z.infer<typeof menuStateSchema>;

export const DEFAULT_MENU_STATE: MenuState = {
  canBack: false,
  canForward: false,
  canUp: false,
  hasFolder: false,
  hasSelection: false,
  selectionIsFolder: false,
  canPaste: false,
  pinned: false,
  canPin: false,
  mode: "grid",
  canLarger: true,
  canSmaller: true,
  showHidden: false,
  panels: { locations: true, preview: true, details: true },
};
