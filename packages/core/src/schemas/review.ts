import { z } from "zod";
import { entryRefSchema } from "./entry";
import { frameRefSchema } from "./time";

// Versions, notes and approvals (the Frame.io side).

export const VERSION_STATUSES = ["inReview", "changesRequested", "approved", "superseded"] as const;

export const versionStackSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  /** "HL_Trailer". */
  name: z.string(),
  versions: z.array(
    z.object({
      n: z.number().int().min(1),
      item: entryRefSchema,
      status: z.enum(VERSION_STATUSES),
      addedAt: z.string(),
    }),
  ),
});
export type VersionStack = z.infer<typeof versionStackSchema>;

export const DRAW_TOOLS = ["pen", "arrow", "rect", "ellipse"] as const;

export const noteSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  item: entryRefSchema,
  version: z.number().int().nullable(),
  /** Null = a note on the whole file. */
  at: frameRefSchema.nullable(),
  /** Set for a note on a range. */
  until: frameRefSchema.nullable(),
  /** Coordinates are normalised 0–1. */
  drawing: z
    .array(
      z.object({
        tool: z.enum(DRAW_TOOLS),
        color: z.string(),
        points: z.array(z.tuple([z.number(), z.number()])),
      }),
    )
    .max(50)
    .nullable(),
  text: z.string().min(1).max(4000),
  author: z.object({ id: z.string(), name: z.string() }),
  /** Set on replies. */
  parentId: z.string().nullable(),
  internal: z.boolean(),
  resolved: z.boolean(),
  createdAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

export const approvalSchema = z.object({
  stackId: z.string(),
  version: z.number().int(),
  reviewer: z.object({ id: z.string(), name: z.string() }),
  decision: z.enum(["approved", "changesRequested"]),
  comment: z.string().max(2000).nullable(),
  at: z.string(),
});
export type Approval = z.infer<typeof approvalSchema>;
