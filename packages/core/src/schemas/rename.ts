import { z } from "zod";
import { entryRefSchema } from "./entry";

export const renameRuleSchema = z.object({
  /** "{project}_{date}_{reel}_{clip}". Tokens are listed in rename/template.ts. */
  template: z.string().min(1).max(400),
  case: z.enum(["keep", "upper", "lower"]),
  spaces: z.enum(["keep", "underscore", "hyphen"]),
  counterStart: z.number().int().min(0),
  find: z.string().max(400).nullable(),
  replace: z.string().max(400).nullable(),
  regex: z.boolean(),
  /** False = only the name shown in Vault changes; the file on disk is untouched. */
  onDisk: z.boolean(),
});
export type RenameRule = z.infer<typeof renameRuleSchema>;

export const RENAME_ROW_STATUSES = ["ok", "clashResolved", "unchanged", "invalid"] as const;
export type RenameRowStatus = (typeof RENAME_ROW_STATUSES)[number];

export const renamePlanRowSchema = z.object({
  item: entryRefSchema,
  from: z.string(),
  to: z.string(),
  status: z.enum(RENAME_ROW_STATUSES),
  reason: z.string().nullable(),
});
export type RenamePlanRow = z.infer<typeof renamePlanRowSchema>;

export const renamePlanSchema = z.object({ rows: z.array(renamePlanRowSchema) });
export type RenamePlan = z.infer<typeof renamePlanSchema>;
