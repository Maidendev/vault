// The batch-rename template: literal text with {tokens}.
//   {project}_{date}_{reel}_{clip}     {original}_{counter:3}

/** Tokens filled from a file's metadata. */
export const RENAME_META_TOKENS = [
  "project",
  "date",
  "reel",
  "clip",
  "camera",
  "scene",
  "take",
  "version",
] as const;
export type RenameMetaToken = (typeof RENAME_META_TOKENS)[number];

/** Every token a template may hold. */
export const RENAME_TOKENS = [...RENAME_META_TOKENS, "counter", "original"] as const;

export type TemplatePart =
  | { type: "text"; text: string }
  | { type: "meta"; token: RenameMetaToken }
  | { type: "original" }
  | { type: "counter"; width: number };

export type TemplateParse = { ok: true; parts: TemplatePart[] } | { ok: false; error: string };

const MAX_COUNTER_WIDTH = 10;

function isMetaToken(name: string): name is RenameMetaToken {
  return (RENAME_META_TOKENS as readonly string[]).includes(name);
}

/** Never throws: a template that can't be read comes back as an error to show. */
export function parseTemplate(template: string): TemplateParse {
  const parts: TemplatePart[] = [];
  let at = 0;
  while (at < template.length) {
    const open = template.indexOf("{", at);
    if (open < 0) {
      parts.push({ type: "text", text: template.slice(at) });
      break;
    }
    if (open > at) parts.push({ type: "text", text: template.slice(at, open) });
    const close = template.indexOf("}", open);
    if (close < 0) return { ok: false, error: "A { in the template is never closed" };
    const body = template.slice(open + 1, close);
    const m = /^([a-z]+)(?::(\d{1,2}))?$/.exec(body);
    if (!m) return { ok: false, error: `{${body}} isn't a token` };
    const name = m[1];
    const arg = m[2];
    if (name === "counter") {
      const width = arg ? parseInt(arg, 10) : 1;
      if (width < 1 || width > MAX_COUNTER_WIDTH) {
        return {
          ok: false,
          error: `{counter} can pad to between 1 and ${MAX_COUNTER_WIDTH} digits`,
        };
      }
      parts.push({ type: "counter", width });
    } else if (arg !== undefined) {
      return { ok: false, error: `{${name}} doesn't take a number` };
    } else if (name === "original") {
      parts.push({ type: "original" });
    } else if (isMetaToken(name)) {
      parts.push({ type: "meta", token: name });
    } else {
      return { ok: false, error: `{${name}} isn't a token` };
    }
    at = close + 1;
  }
  if (parts.length === 0) return { ok: false, error: "The template is empty" };
  return { ok: true, parts };
}
