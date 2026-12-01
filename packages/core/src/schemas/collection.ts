import { z } from "zod";
import { entryRefSchema } from "./entry";
import { searchQuerySchema } from "./search";

// Manual collections point at files without moving them; smart collections
// are saved searches.

export const collectionSchema = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  name: z.string().max(120),
  kind: z.enum(["manual", "smart"]),
  /** Manual collections. */
  items: z.array(entryRefSchema).optional(),
  /** Smart collections. */
  query: searchQuerySchema.optional(),
});
export type Collection = z.infer<typeof collectionSchema>;
