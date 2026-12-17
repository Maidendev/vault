import { aiAuditLineSchema, type AiAuditLine } from "@maiden-vault/core";
import fs from "node:fs/promises";
import path from "node:path";

// The AI audit log (`ai-audit.jsonl` in the app's data folder): one line for every call
// made to an AI service. It records that a call happened and how big it was, never what
// was in it. The schema is strict, so a field that isn't on the list (a key, a search, a
// file name, a signed address) can't be written even by mistake.

export interface AuditLog {
  append(line: AiAuditLine): void;
  /** Resolves when everything appended so far is on disk. */
  idle(): Promise<void>;
}

/** `file` null keeps nothing (tests that don't look at the log). */
export function createAuditLog(file: string | null): AuditLog {
  let writing: Promise<void> = Promise.resolve();
  return {
    append(line) {
      const checked = aiAuditLineSchema.safeParse(line);
      if (!checked.success || file === null) return;
      const text = `${JSON.stringify(checked.data)}\n`;
      // One after another, so lines never interleave. A log that can't be written must
      // not stop the work it describes.
      writing = writing
        .then(async () => {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.appendFile(file, text, "utf8");
        })
        .catch(() => undefined);
    },
    idle: () => writing,
  };
}
