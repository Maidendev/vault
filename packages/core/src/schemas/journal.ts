import { z } from "zod";
import { entryRefSchema } from "./entry";

// The undo journal. An entry is written before the change happens, and undo
// replays it backwards. Vault never deletes a file: "trash" means it was
// moved to the OS trash (DATA_MODEL.md's first sketch called this "delete").

export const JOURNAL_ACTIONS = ["rename", "move", "copy", "trash", "relink", "metaEdit"] as const;
export type JournalAction = (typeof JOURNAL_ACTIONS)[number];

export const journalEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  by: z.string().nullable(),
  action: z.enum(JOURNAL_ACTIONS),
  ops: z.array(
    z.object({
      from: entryRefSchema,
      to: entryRefSchema.nullable(),
      fingerprint: z.string().nullable(),
    }),
  ),
  undoneAt: z.string().nullable(),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;
