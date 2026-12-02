import { z } from "zod";
import { entryRefSchema } from "./entry";

// The undo journal. An entry is written before the change happens, and undo
// replays it backwards. Vault never deletes a file: "trash" means it was
// moved to the OS trash (DATA_MODEL.md's first sketch called this "delete").

// "create" is a new file Vault made (a zip). "copy" is a copy made from a drop.
export const JOURNAL_ACTIONS = [
  "rename",
  "move",
  "copy",
  "create",
  "trash",
  "relink",
  "metaEdit",
] as const;
export type JournalAction = (typeof JOURNAL_ACTIONS)[number];

// An entry is written as "planned" before anything happens, then again as
// "done" or "failed". The journal file is append-only; the last line for an id wins.
export const JOURNAL_STATUSES = ["planned", "done", "failed"] as const;

export const journalEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  by: z.string().nullable(),
  action: z.enum(JOURNAL_ACTIONS),
  status: z.enum(JOURNAL_STATUSES),
  ops: z.array(
    z.object({
      /** Null when the source isn't on a drive Vault knows (a copy dragged in from elsewhere). */
      from: entryRefSchema.nullable(),
      to: entryRefSchema.nullable(),
      /** "size:mtimeMs" of what was created, so undo can tell if it has changed since. */
      fingerprint: z.string().nullable(),
    }),
  ),
  undoneAt: z.string().nullable(),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;
