import { z } from "zod";
import { entryRefSchema } from "./entry";

// QC links are read from Maiden, not owned by Vault. Vault shows Maiden's
// verdicts; it never computes one, and never invents a spec name.

export const QC_VERDICTS = ["pass", "warn", "fail"] as const;
export type QcVerdict = (typeof QC_VERDICTS)[number];

export const qcLinkSchema = z.object({
  item: entryRefSchema,
  maidenAssetId: z.string(),
  reports: z.array(
    z.object({
      /** "report-0003" (Maiden's key). */
      version: z.string(),
      verdict: z.enum(QC_VERDICTS),
      errors: z.number().int(),
      warnings: z.number().int(),
      /** Spec name as Maiden reports it. */
      spec: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type QcLink = z.infer<typeof qcLinkSchema>;
