import { z } from "zod";
import { entryRefSchema } from "./entry";
import { frameRefSchema } from "./time";

export const projectCoverSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("frame"), item: entryRefSchema, at: frameRefSchema }),
  z.object({ kind: z.literal("image"), url: z.string() }),
  z.object({ kind: z.literal("latestApproved") }),
]);
export type ProjectCover = z.infer<typeof projectCoverSchema>;

export const PROJECT_STATUSES = ["active", "delivered", "archived"] as const;

export const projectSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  /** Feature, Series, Commercial… */
  type: z.string().max(60).nullable(),
  cover: projectCoverSchema.nullable(),
  /** Linked folders, local or cloud. */
  roots: z.array(entryRefSchema),
  folderTemplate: z.array(z.string()).optional(),
  /** Link to Maiden's own project, if any. */
  maidenProjectId: z.string().nullable(),
  status: z.enum(PROJECT_STATUSES),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof projectSchema>;
