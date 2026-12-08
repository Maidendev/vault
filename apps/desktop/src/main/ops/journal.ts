import { journalEntrySchema, type JournalEntry } from "@maiden-vault/core";
import fs from "node:fs/promises";
import path from "node:path";

// The undo journal: one JSON entry per line in the app's own data folder
// (never on a media drive). Append-only. A change is written as "planned"
// before it happens and again as "done" or "failed" afterwards; the last line
// for an id is its current state. Undo marks an entry with `undoneAt`.

export class Journal {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  /** Add a line and make sure it reached the disk, so "written before it happens" is true. */
  async append(entry: JournalEntry): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const handle = await fs.open(this.file, "a");
    try {
      await handle.write(`${JSON.stringify(journalEntrySchema.parse(entry))}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  /** Each entry's latest state, oldest first. Lines that don't parse are ignored. */
  async entries(): Promise<JournalEntry[]> {
    let text: string;
    try {
      text = await fs.readFile(this.file, "utf8");
    } catch {
      return [];
    }
    const latest = new Map<string, JournalEntry>();
    for (const line of text.split("\n")) {
      if (line.trim() === "") continue;
      try {
        const parsed = journalEntrySchema.safeParse(JSON.parse(line) as unknown);
        // Map keeps first-seen order while the newest state wins.
        if (parsed.success) latest.set(parsed.data.id, parsed.data);
      } catch {
        // A torn or hand-edited line: skip it.
      }
    }
    return [...latest.values()];
  }

  /** The newest finished copy, zip, rename, move or delete that hasn't been undone or acknowledged. */
  async lastUndoable(): Promise<JournalEntry | null> {
    const all = await this.entries();
    for (let i = all.length - 1; i >= 0; i -= 1) {
      const entry = all[i];
      if (
        entry &&
        entry.status === "done" &&
        entry.undoneAt === null &&
        (entry.action === "copy" ||
          entry.action === "create" ||
          entry.action === "rename" ||
          entry.action === "move" ||
          entry.action === "trash")
      ) {
        return entry;
      }
    }
    return null;
  }
}
