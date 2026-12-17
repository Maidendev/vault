import { splitExt } from "../paths";
import {
  MAX_SCENES,
  MAX_SCRIPT_CHARS,
  type ParsedScript,
  type Scene,
  type SceneSetting,
  type ScriptFormat,
} from "../schemas/script";

// Reading a script into scenes. Two formats, both plain text, so nothing here needs a
// library: Fountain (https://fountain.io/syntax) and Final Draft's .fdx (XML).
//
// Pure: text in, scenes out. The desktop app reads the file and hands the text over.
// A script that can't be made sense of gives no scenes and a warning, never an exception.

/** The format a file name promises, or null when Vault can't read that kind of script. */
export function scriptFormatForName(name: string): ScriptFormat | null {
  const ext = splitExt(name).ext.toLowerCase();
  if (ext === ".fountain" || ext === ".spmd") return "fountain";
  if (ext === ".fdx") return "fdx";
  return null;
}

export interface HeadingParts {
  setting: SceneSetting;
  location: string;
  timeOfDay: string | null;
}

const SETTING_PREFIX =
  /^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?)(?=$|[\s.\-–—])\s*[-–—]?\s*/i;

/** "INT. HARBOR OFFICE - NIGHT" → INT, "HARBOR OFFICE", "NIGHT". */
export function parseHeading(heading: string): HeadingParts {
  const text = heading.trim();
  const prefix = SETTING_PREFIX.exec(text);
  let setting: SceneSetting = "OTHER";
  let rest = text;
  if (prefix) {
    const tag = (prefix[1] ?? "").toUpperCase();
    setting = tag.includes("/") ? "INT/EXT" : tag.startsWith("INT") ? "INT" : "EXT";
    rest = text.slice(prefix[0].length).trim();
  }
  // The time of day follows the last dash: "HARBOR - OFFICE - NIGHT" keeps "HARBOR - OFFICE".
  const dash = [...rest.matchAll(/\s+[-–—]+\s+/g)].pop();
  if (dash?.index !== undefined && dash.index > 0) {
    const time = rest.slice(dash.index + dash[0].length).trim();
    return {
      setting,
      location: rest.slice(0, dash.index).trim(),
      timeOfDay: time === "" ? null : time,
    };
  }
  return { setting, location: rest, timeOfDay: null };
}

/** One piece of a script, in order. Both readers produce these; `buildScript` groups them. */
export interface ScriptElement {
  kind: "heading" | "action" | "synopsis" | "character" | "dialogue";
  text: string;
  /** Headings only: the printed scene number, if any. */
  number?: string | null;
}

const clip = (text: string, max: number) => (text.length <= max ? text : text.slice(0, max).trim());
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** A scene number as printed: letters, digits, dashes and dots, 16 characters at most. */
function cleanNumber(raw: string | null | undefined): string | null {
  const text = (raw ?? "").replace(/[^A-Za-z0-9.-]/g, "").slice(0, 16);
  return text === "" ? null : text;
}

interface OpenScene {
  heading: string;
  number: string | null;
  action: string[];
  synopsis: string[];
  characters: string[];
  dialogue: string[];
}

/** Groups a run of elements into scenes. Anything before the first heading (FADE IN:) is left out. */
export function buildScript(
  elements: readonly ScriptElement[],
  format: ScriptFormat,
  title: string | null,
): ParsedScript {
  const warnings: string[] = [];
  const scenes: Scene[] = [];
  let dropped = 0;

  const close = (open: OpenScene | null) => {
    if (!open) return;
    if (scenes.length >= MAX_SCENES) {
      dropped += 1;
      return;
    }
    const parts = parseHeading(open.heading);
    const told = open.synopsis.length > 0 ? open.synopsis : open.action;
    scenes.push({
      index: scenes.length + 1,
      number: open.number,
      heading: clip(open.heading, 300),
      setting: parts.setting,
      location: clip(parts.location, 300),
      timeOfDay: parts.timeOfDay === null ? null : clip(parts.timeOfDay, 80),
      summary: clip(told.join(" "), 2000),
      characters: open.characters.slice(0, 200),
      dialogue: open.dialogue.slice(0, 1000),
    });
  };

  let open: OpenScene | null = null;
  for (const element of elements) {
    const text = oneLine(element.text);
    if (element.kind === "heading") {
      close(open);
      open =
        text === ""
          ? null
          : {
              heading: text,
              number: cleanNumber(element.number),
              action: [],
              synopsis: [],
              characters: [],
              dialogue: [],
            };
      continue;
    }
    if (!open || text === "") continue;
    if (element.kind === "action") open.action.push(text);
    else if (element.kind === "synopsis") open.synopsis.push(text);
    else if (element.kind === "dialogue") open.dialogue.push(clip(text, 1000));
    else {
      const name = clip(text, 80);
      if (!open.characters.includes(name)) open.characters.push(name);
    }
  }
  close(open);

  if (scenes.length === 0) {
    warnings.push("No scene headings were found in this script.");
  } else if (scenes.every((scene) => scene.number === null)) {
    warnings.push("This script has no scene numbers, so scenes are counted in order.");
  } else if (scenes.some((scene) => scene.number === null)) {
    warnings.push("Some scenes have no scene number; those are counted in order.");
  }
  if (dropped > 0) {
    warnings.push(
      `Only the first ${MAX_SCENES.toLocaleString("en-US")} scenes were read; ${dropped.toLocaleString("en-US")} more were left out.`,
    );
  }
  const cleanTitle = title === null ? "" : clip(oneLine(title), 300);
  return {
    script: { title: cleanTitle === "" ? null : cleanTitle, format, scenes },
    warnings,
  };
}

// ---------------------------------------------------------------- Fountain

const FOUNTAIN_HEADING = /^(INT|EXT|EST|I\/E)(\.|\s|\/)/i;

/** Drops Fountain's emphasis marks (*bold*, _underline_) and keeps an escaped \* as a star. */
function plainFountain(text: string): string {
  return text
    .replace(/\\\*/g, "\u0001")
    .replace(/\*+/g, "")
    .replace(/(^|\s)_+(?=\S)/g, "$1")
    .replace(/(\S)_+(?=\s|$)/g, "$1")
    .split("\u0001")
    .join("*");
}

/** Upper case, with at least one letter: how Fountain tells a character cue from action. */
function isUpperLine(text: string): boolean {
  return /[A-Za-z]/.test(text) && text === text.toUpperCase();
}

export function parseFountain(source: string): ParsedScript {
  const text = (source.charCodeAt(0) === 0xfeff ? source.slice(1) : source) // byte-order mark
    .slice(0, MAX_SCRIPT_CHARS)
    .replace(/\r\n?/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "") // boneyard: text the writer cut
    .replace(/\[\[[\s\S]*?\]\]/g, ""); // notes
  const lines = text.split("\n");

  // The title page: "Key: value" lines at the very top, ending at the first blank line.
  let title: string | null = null;
  let at = 0;
  while (at < lines.length && (lines[at] ?? "").trim() === "") at += 1;
  if (/^[A-Za-z][A-Za-z ]{0,30}:/.test(lines[at] ?? "")) {
    let key = "";
    for (; at < lines.length; at += 1) {
      const line = lines[at] ?? "";
      if (line.trim() === "") break;
      const pair = /^([A-Za-z][A-Za-z ]{0,30}):\s*(.*)$/.exec(line);
      if (pair) {
        key = (pair[1] ?? "").trim().toLowerCase();
        if (key === "title" && (pair[2] ?? "").trim() !== "") title = pair[2] ?? "";
      } else if (key === "title") {
        title = title === null ? line.trim() : `${title} ${line.trim()}`;
      }
    }
  }
  if (title !== null) title = plainFountain(title);

  const elements: ScriptElement[] = [];
  let inDialogue = false;
  const blank = (index: number) =>
    index < 0 || index >= lines.length || (lines[index] ?? "").trim() === "";

  for (let i = at; i < lines.length; i += 1) {
    const line = (lines[i] ?? "").trim();
    if (line === "") {
      inDialogue = false;
      continue;
    }
    if (inDialogue) {
      // Everything up to the next blank line is spoken, except (parentheticals).
      if (!/^\(.*\)$/.test(line)) elements.push({ kind: "dialogue", text: plainFountain(line) });
      continue;
    }
    if (/^={3,}$/.test(line)) continue; // page break
    if (line.startsWith("=")) {
      elements.push({ kind: "synopsis", text: plainFountain(line.slice(1)) });
      continue;
    }
    if (line.startsWith("#")) continue; // section heading (an outline level, not a scene)

    const forcedHeading = /^\.[^.]/.test(line);
    if (forcedHeading || (blank(i - 1) && blank(i + 1) && FOUNTAIN_HEADING.test(line))) {
      const body = forcedHeading ? line.slice(1).trim() : line;
      const numbered = /^(.*?)\s*#([^#]+)#$/.exec(body);
      elements.push({
        kind: "heading",
        text: plainFountain(numbered ? (numbered[1] ?? "") : body),
        number: numbered ? (numbered[2] ?? null) : null,
      });
      continue;
    }
    if (line.startsWith(">")) continue; // forced transition, or centred text
    if (line.startsWith("~")) continue; // lyrics
    if (line.startsWith("!")) {
      elements.push({ kind: "action", text: plainFountain(line.slice(1)) });
      continue;
    }
    if (blank(i - 1) && blank(i + 1) && isUpperLine(line) && /TO:$/.test(line)) continue; // CUT TO:

    // A character cue: upper case with a line of speech right under it, or forced with "@".
    const cue = line
      .replace(/\s*\^$/, "") // dual dialogue
      .replace(/\s*\([^)]*\)\s*$/, ""); // (V.O.), (CONT'D)
    const forcedCue = line.startsWith("@");
    if (!blank(i + 1) && (forcedCue || (blank(i - 1) && isUpperLine(cue)))) {
      elements.push({ kind: "character", text: plainFountain(forcedCue ? cue.slice(1) : cue) });
      inDialogue = true;
      continue;
    }
    elements.push({ kind: "action", text: plainFountain(line) });
  }
  return buildScript(elements, "fountain", title);
}

// ---------------------------------------------------------------- Final Draft (.fdx)

function decodeXml(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g,
    (whole: string, entity: string) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      const code = entity.startsWith("#x")
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    },
  );
}

function attribute(attrs: string, name: string): string | null {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return found ? decodeXml(found[1] ?? found[2] ?? "") : null;
}

const FDX_KINDS: Record<string, ScriptElement["kind"]> = {
  "scene heading": "heading",
  action: "action",
  general: "action",
  shot: "action",
  character: "character",
  dialogue: "dialogue",
};

/**
 * Final Draft's XML: <Paragraph Type="Scene Heading" Number="14"><Text>…</Text></Paragraph>.
 * Read with a small tag scanner (packages/core has no DOM). The title page and each
 * scene's properties hold paragraphs of their own, which are not part of the script's text.
 *
 * VERIFY against files saved by current Final Draft versions: this follows the published
 * .fdx layout and hand-made fixtures; no file from Final Draft itself was at hand.
 */
export function parseFdx(source: string): ParsedScript {
  const text = source.slice(0, MAX_SCRIPT_CHARS).replace(/<!--[\s\S]*?-->/g, "");
  if (!/<FinalDraft\b/.test(text)) return buildScript([], "fdx", null);

  const elements: ScriptElement[] = [];
  const stack: { type: string; number: string | null; text: string }[] = [];
  /** How deep inside a part that isn't script text (title page, scene properties). */
  let outside = 0;
  let titleDepth = 0;
  const titleLines: string[] = [];

  const tag = /<(\/?)([A-Za-z][\w.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(text)) !== null) {
    const closing = match[1] === "/";
    const name = match[2] ?? "";
    const attrs = match[3] ?? "";
    const selfClosing = match[4] === "/";

    if (name === "TitlePage" || name === "SceneProperties") {
      if (!selfClosing) {
        outside += closing ? -1 : 1;
        if (name === "TitlePage") titleDepth += closing ? -1 : 1;
      }
      continue;
    }
    if (name === "Text" && !closing && !selfClosing) {
      const end = text.indexOf("</Text>", tag.lastIndex);
      if (end < 0) break;
      const content = decodeXml(text.slice(tag.lastIndex, end).replace(/<[^>]*>/g, ""));
      tag.lastIndex = end + "</Text>".length;
      if (titleDepth > 0) {
        if (content.trim() !== "") titleLines.push(content.trim());
      } else if (outside === 0) {
        const top = stack[stack.length - 1];
        if (top) top.text += content;
      }
      continue;
    }
    if (name !== "Paragraph" || outside > 0 || selfClosing) continue;
    if (!closing) {
      stack.push({
        type: (attribute(attrs, "Type") ?? "").toLowerCase(),
        number: attribute(attrs, "Number"),
        text: "",
      });
      continue;
    }
    const paragraph = stack.pop();
    if (!paragraph) continue;
    const kind = FDX_KINDS[paragraph.type];
    if (kind) elements.push({ kind, text: paragraph.text, number: paragraph.number });
  }
  // The title page's first line of text is the title, as Final Draft lays it out.
  return buildScript(elements, "fdx", titleLines[0] ?? null);
}

/** Reads a script in the format its file name promised. */
export function parseScript(source: string, format: ScriptFormat): ParsedScript {
  return format === "fdx" ? parseFdx(source) : parseFountain(source);
}
