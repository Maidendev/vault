import { z } from "zod";
import { ENTRY_KINDS, entryRefSchema } from "./entry";

// Auto-organize: rules propose moves; a person approves them.

export const organizeRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  when: z.object({
    kinds: z.array(z.enum(ENTRY_KINDS)).optional(),
    nameMatches: z.string().optional(),
    hasMeta: z.array(z.string()).optional(),
  }),
  /** "02_Dailies/Day {shootDay}/{camera}". */
  to: z.string(),
});
export type OrganizeRule = z.infer<typeof organizeRuleSchema>;

export const organizePlanSchema = z.object({
  moves: z.array(
    z.object({ item: entryRefSchema, to: z.string(), ruleId: z.string(), why: z.string() }),
  ),
  unplaced: z.array(z.object({ item: entryRefSchema, reason: z.string() })),
});
export type OrganizePlan = z.infer<typeof organizePlanSchema>;
