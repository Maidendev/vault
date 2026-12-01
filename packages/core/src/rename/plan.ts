// The batch-rename engine: items + rule → a plan a person reads and approves.
// It never touches a disk and never throws on user input; anything it can't
// do is a row with a status and a reason.
//
// Per row, in order: render the template → find and replace → case → spaces →
// replace illegal characters → put the extension back → check length → resolve
// clashes.

import { splitExt } from "../paths";
import type { EntryRef } from "../schemas/entry";
import type { RenamePlan, RenamePlanRow, RenameRule } from "../schemas/rename";
import { MAX_NAME_BYTES, isReservedWindowsName, sanitizeStem, utf8ByteLength } from "./sanitize";
import { parseTemplate, type TemplatePart } from "./template";

export interface RenameItem {
  ref: EntryRef;
  /** Current name, with extension. */
  name: string;
  /** Folders (and packages) have no extension to keep. */
  isFolder?: boolean;
  /** Token values: project, date, reel, clip, camera, scene, take, version. */
  meta: Readonly<Record<string, string | null | undefined>>;
}

export interface RenameContext {
  /** Every name already in the folder, in the batch or not. */
  existingNames: readonly string[];
  /** Default false: "Clip.mov" and "clip.mov" clash, as on Windows and macOS. */
  caseSensitive?: boolean;
}

type Rendered = { ok: true; stem: string; usedCounter: boolean } | { ok: false; missing: string };

function render(parts: TemplatePart[], item: RenameItem, stem: string, counter: number): Rendered {
  let out = "";
  let usedCounter = false;
  for (const part of parts) {
    if (part.type === "text") out += part.text;
    else if (part.type === "original") out += stem;
    else if (part.type === "counter") {
      out += String(counter).padStart(part.width, "0");
      usedCounter = true;
    } else {
      const value = (item.meta[part.token] ?? "").trim();
      // A missing value never leaves an empty segment ("HL__C012"): the row stays as it is.
      if (!value) return { ok: false, missing: part.token };
      out += value;
    }
  }
  return { ok: true, stem: out, usedCounter };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function everyRowInvalid(items: readonly RenameItem[], reason: string): RenamePlan {
  return {
    rows: items.map((item) => ({
      item: item.ref,
      from: item.name,
      to: item.name,
      status: "invalid",
      reason,
    })),
  };
}

export function planRename(
  items: readonly RenameItem[],
  rule: RenameRule,
  ctx: RenameContext,
): RenamePlan {
  const template = parseTemplate(rule.template);
  if (!template.ok) return everyRowInvalid(items, template.error);

  let finder: RegExp | null = null;
  if (rule.find) {
    if (rule.regex) {
      try {
        finder = new RegExp(rule.find, "g");
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        return everyRowInvalid(items, `Find isn't a valid regular expression: ${why}`);
      }
    } else {
      finder = new RegExp(escapeRegExp(rule.find), "g");
    }
  }
  const replacement = rule.replace ?? "";

  const fold = (name: string) => (ctx.caseSensitive ? name : name.toLowerCase());
  // Names nobody else may take. A file being renamed keeps its old name
  // reserved too: handing it to another row would need the renames to run in
  // a careful order, and a plan must be safe to apply in any order.
  const taken = new Set<string>();
  for (const name of ctx.existingNames) taken.add(fold(name));
  for (const item of items) taken.add(fold(item.name));

  const rows: RenamePlanRow[] = [];
  let counter = rule.counterStart;

  for (const item of items) {
    const row = (to: string, status: RenamePlanRow["status"], reason: string | null) =>
      rows.push({ item: item.ref, from: item.name, to, status, reason });

    const { stem, ext } = item.isFolder ? { stem: item.name, ext: "" } : splitExt(item.name);

    const rendered = render(template.parts, item, stem, counter);
    if (!rendered.ok) {
      row(item.name, "unchanged", `No {${rendered.missing}} value for this file`);
      continue;
    }
    if (rendered.usedCounter) counter += 1;

    let next = rendered.stem;
    if (finder) {
      // In plain-text mode the replacement is literal too ("$1" stays "$1").
      next = rule.regex
        ? next.replace(finder, replacement)
        : next.replace(finder, () => replacement);
    }
    if (rule.case === "upper") next = next.toUpperCase();
    else if (rule.case === "lower") next = next.toLowerCase();
    if (rule.spaces === "underscore") next = next.replace(/\s+/g, "_");
    else if (rule.spaces === "hyphen") next = next.replace(/\s+/g, "-");
    next = sanitizeStem(next);

    if (!next) {
      row(item.name, "invalid", "The new name would be empty");
      continue;
    }
    if (isReservedWindowsName(next)) {
      row(item.name, "invalid", `${next} is a reserved name on Windows`);
      continue;
    }

    let to = next + ext;
    if (utf8ByteLength(to) > MAX_NAME_BYTES) {
      row(item.name, "invalid", `The new name is longer than ${MAX_NAME_BYTES} bytes`);
      continue;
    }
    if (to === item.name) {
      row(item.name, "unchanged", "Already has this name");
      continue;
    }

    const own = fold(item.name);
    let status: RenamePlanRow["status"] = "ok";
    let reason: string | null = null;
    if (fold(to) !== own && taken.has(fold(to))) {
      let n = 2;
      let candidate = `${next}_${n}${ext}`;
      while (fold(candidate) !== own && taken.has(fold(candidate))) {
        n += 1;
        candidate = `${next}_${n}${ext}`;
      }
      if (utf8ByteLength(candidate) > MAX_NAME_BYTES) {
        row(item.name, "invalid", `The new name is longer than ${MAX_NAME_BYTES} bytes`);
        continue;
      }
      to = candidate;
      status = "clashResolved";
      reason = "Clash · suffix added";
    }
    taken.add(fold(to));
    row(to, status, reason);
  }

  return { rows };
}
