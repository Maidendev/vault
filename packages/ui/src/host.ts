import type { EntryRef, MenuCommand, MenuState } from "@maiden-vault/core";

/**
 * What a desktop shell gives the UI besides files: the menu bar and the
 * system's file manager. Optional: the website has neither, and the UI works
 * without it (the same actions live in right-click menus and the toolbar).
 */
export interface VaultHost {
  /** The person chose a menu item. Returns the unsubscribe. */
  onCommand(cb: (command: MenuCommand) => void): () => void;
  /** Tell the menu what's on screen so items grey out and tick. */
  setMenuState(state: MenuState): void;
  reveal(ref: EntryRef): Promise<void>;
  copyPath(ref: EntryRef): Promise<void>;
  /** "Show in File Explorer" or "Reveal in Finder". */
  readonly revealLabel: string;
}
