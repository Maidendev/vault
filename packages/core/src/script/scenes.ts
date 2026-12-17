import { splitExt } from "../paths";
import { isReservedWindowsName, sanitizeStem, utf8ByteLength } from "../rename/sanitize";
import type { EntryRef } from "../schemas/entry";
import type {
  Scene,
  SceneConfidence,
  SceneEvidence,
  SceneFolderRow,
  SceneSortPlan,
} from "../schemas/script";

// What Vault does with a script's scenes: names one folder per scene, and works out
// which scene a shot belongs to. Pure, so every rule is tested. Nothing here moves a
// file: the results are plans a person reads and approves.

// ---------------------------------------------------------------- scene folders

/** "014 INT. HARBOR OFFICE - NIGHT". */
export const DEFAULT_SCENE_FOLDER_TEMPLATE = "{number:3} {heading}";
export const SCENE_FOLDER_TOKENS = ["number", "heading", "location", "time", "setting"] as const;
const MAX_FOLDER_NAME_BYTES = 200;

/** What a scene is called: its printed number, or its place in the script when it has none. */
export function sceneLabel(scene: Scene): string {
  return scene.number ?? String(scene.index);
}

/** Null when the pattern can be used; otherwise what is wrong with it, in words. */
export function checkSceneFolderTemplate(template: string): string | null {
  if (template.trim() === "") return "Type a name pattern.";
  let distinct = false;
  for (const found of template.matchAll(/\{([^{}]*)\}/g)) {
    const [name = "", width] = (found[1] ?? "").split(":");
    if (!(SCENE_FOLDER_TOKENS as readonly string[]).includes(name)) {
      return `{${found[1] ?? ""}} isn't something a scene folder can be named after.`;
    }
    if (width !== undefined && (name !== "number" || !/^\d{1,2}$/.test(width))) {
      return `{${found[1] ?? ""}} isn't written correctly. Only {number} takes a width, as in {number:3}.`;
    }
    if (name === "number" || name === "heading" || name === "location") distinct = true;
  }
  if (!distinct) {
    return "Use {number}, {heading} or {location}, or every scene would get the same name.";
  }
  return null;
}

const padLeadingDigits = (label: string, width: number) => {
  const parts = /^(\d+)(.*)$/.exec(label);
  return parts ? `${(parts[1] ?? "").padStart(width, "0")}${parts[2] ?? ""}` : label;
};

const trimEdges = (name: string) => name.replace(/^[\s\-_.]+/, "").replace(/[\s\-_]+$/, "");

/**
 * The folder name for a scene, safe on Windows and macOS. "" when nothing usable is
 * left (a heading made only of characters a name can't hold).
 */
export function sceneFolderName(scene: Scene, template: string): string {
  const rendered = template.replace(
    /\{([a-z]+)(?::(\d{1,2}))?\}/g,
    (whole: string, name: string, width: string | undefined) => {
      switch (name) {
        case "number":
          return width === undefined
            ? sceneLabel(scene)
            : padLeadingDigits(sceneLabel(scene), Number(width));
        case "heading":
          return scene.heading;
        case "location":
          return scene.location;
        case "time":
          return scene.timeOfDay ?? "";
        case "setting":
          return scene.setting === "OTHER" ? "" : scene.setting;
        default:
          return whole;
      }
    },
  );
  // "INT./EXT." would otherwise become "INT._EXT.".
  const clean = (text: string) => trimEdges(sanitizeStem(text));
  let name = clean(rendered.replace(/[\\/]+/g, "-").replace(/\s+/g, " "));
  while (utf8ByteLength(name) > MAX_FOLDER_NAME_BYTES) {
    name = clean([...name].slice(0, -1).join(""));
  }
  return name;
}

/**
 * One row per scene: the folder to make, or the one already there. `existing` is what
 * is in the parent folder now. Two scenes never share a folder: the second gets "_2".
 * Asking again after the folders exist answers "exists" for every row.
 */
export function planSceneFolderRows(
  scenes: readonly Scene[],
  template: string,
  existing: readonly { name: string; isFolder: boolean }[],
): SceneFolderRow[] {
  const key = (name: string) => name.normalize("NFC").toLowerCase();
  const folders = new Set(existing.filter((e) => e.isFolder).map((e) => key(e.name)));
  const files = new Set(existing.filter((e) => !e.isFolder).map((e) => key(e.name)));
  const used = new Set<string>();

  return scenes.map((scene): SceneFolderRow => {
    const wanted = sceneFolderName(scene, template);
    if (wanted === "" || isReservedWindowsName(wanted)) {
      return {
        sceneIndex: scene.index,
        name: wanted,
        status: "invalid",
        reason: "No usable folder name could be made from this scene's heading.",
      };
    }
    const sharedWithScene = used.has(key(wanted));
    const taken = (candidate: string) => used.has(key(candidate)) || files.has(key(candidate));
    let name = wanted;
    for (let n = 2; taken(name) && n < 10_000; n += 1) name = `${wanted}_${n}`;
    used.add(key(name));
    return {
      sceneIndex: scene.index,
      name,
      status: folders.has(key(name)) ? "exists" : "create",
      reason:
        name === wanted
          ? null
          : sharedWithScene
            ? "Another scene has the same name."
            : "A file with that name is already there.",
    };
  });
}

// ---------------------------------------------------------------- which scene is a shot from

export interface SceneMatch {
  sceneIndex: number;
  evidence: SceneEvidence;
  confidence: SceneConfidence;
  why: string;
}

/** "014a", "14-A" and "14A" are the same scene. */
export function normalizeSceneNumber(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=\d)/, "");
}

/**
 * The scene a number points at, and how it was found: "number" is the script's own
 * number; "setup" means the letters were a camera setup (slate 14A, script scene 14);
 * "order" means the script has no numbers, so scenes were counted.
 */
export function findSceneByNumber(
  raw: string,
  scenes: readonly Scene[],
): { scene: Scene; how: "number" | "setup" | "order" } | null {
  const wanted = normalizeSceneNumber(raw);
  if (wanted === "") return null;
  const numbered = scenes.filter((scene) => scene.number !== null);
  const byNumber = (value: string) =>
    numbered.find((scene) => normalizeSceneNumber(scene.number ?? "") === value);

  const exact = byNumber(wanted);
  if (exact) return { scene: exact, how: "number" };
  const parts = /^(\d+)([A-Z]+)$/.exec(wanted);
  if (parts) {
    const base = byNumber(parts[1] ?? "");
    if (base) return { scene: base, how: "setup" };
  }
  if (numbered.length === 0) {
    const place = Number(/^\d+/.exec(wanted)?.[0] ?? "0");
    const scene = scenes[place - 1];
    if (place >= 1 && scene) return { scene, how: "order" };
  }
  return null;
}

export interface SceneNumberInName {
  digits: string;
  letters: string;
  take: string | null;
  /** "tagged": the name says scene ("Sc014"); "slate": it starts the way a slate reads ("14A-3"). */
  pattern: "tagged" | "slate";
}

const TAGGED =
  /(?:^|[^A-Za-z0-9])(?:scene|scn|sc)[\s._-]*0*(\d{1,4})([A-Za-z]{0,2})(?![A-Za-z0-9])/i;
const TAKE = /(?:^|[^A-Za-z0-9])(?:take|tk|t)[\s._-]*0*(\d{1,3})(?![A-Za-z0-9])/i;
const SLATE =
  /^0*(\d{1,4})([A-Za-z]{0,2})[\s._-]+(?:(?:take|tk|t)[\s._-]*)?0*(\d{1,3})(?![A-Za-z0-9])/i;
const DATE_LIKE = /^\d{2,4}[-_.]\d{1,2}[-_.]\d{1,4}(?!\d)/;

/** The scene number a file name carries, if it carries one. Camera names (A003_C012) carry none. */
export function sceneNumberInName(fileName: string): SceneNumberInName | null {
  const stem = splitExt(fileName).stem;
  const tagged = TAGGED.exec(stem);
  if (tagged) {
    return {
      digits: tagged[1] ?? "",
      letters: (tagged[2] ?? "").toUpperCase(),
      take: TAKE.exec(stem)?.[1] ?? null,
      pattern: "tagged",
    };
  }
  if (DATE_LIKE.test(stem)) return null;
  const slate = SLATE.exec(stem);
  if (slate) {
    return {
      digits: slate[1] ?? "",
      letters: (slate[2] ?? "").toUpperCase(),
      take: slate[3] ?? null,
      pattern: "slate",
    };
  }
  return null;
}

const orderNote = " The script has no scene numbers, so scenes were counted in order.";

export function matchSceneFromName(fileName: string, scenes: readonly Scene[]): SceneMatch | null {
  const found = sceneNumberInName(fileName);
  if (!found) return null;
  const written = `${found.digits}${found.letters}`;
  const hit = findSceneByNumber(written, scenes);
  if (!hit) return null;
  const take = found.take === null ? "" : `, take ${found.take}`;
  const setup = hit.how === "setup" ? ` (setup ${found.letters})` : "";
  return {
    sceneIndex: hit.scene.index,
    evidence: "name",
    confidence: hit.how === "order" ? "possible" : found.pattern === "tagged" ? "exact" : "likely",
    why:
      (found.pattern === "tagged"
        ? `The file name says scene ${written}${setup}${take}.`
        : `The file name starts like a slate: ${written}${setup}${take}.`) +
      (hit.how === "order" ? orderNote : ""),
  };
}

/** From the Scene field a person filled in. */
export function matchSceneFromField(value: string, scenes: readonly Scene[]): SceneMatch | null {
  const hit = findSceneByNumber(value, scenes);
  if (!hit) return null;
  return {
    sceneIndex: hit.scene.index,
    evidence: "metadata",
    confidence: hit.how === "order" ? "possible" : "exact",
    why: `Its Scene field says ${value.trim()}.` + (hit.how === "order" ? orderNote : ""),
  };
}

const PHRASE_WORDS = 3;
const MIN_PHRASES = 4;

function wordsOf(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ'’]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
}

function phrasesOf(text: string, into: Set<string>): void {
  const words = wordsOf(text);
  for (let i = 0; i + PHRASE_WORDS <= words.length; i += 1) {
    into.add(words.slice(i, i + PHRASE_WORDS).join(" "));
  }
}

/**
 * Compares what is said in a clip with every scene's dialogue, three words at a time.
 * A clip is matched only when one scene clearly wins: at least half of its phrases
 * are in that scene and twice as many as in any other ("likely"), or a quarter and
 * half as many again ("possible"). Otherwise it stays unmatched.
 */
export function createTranscriptMatcher(
  scenes: readonly Scene[],
): (transcript: string) => SceneMatch | null {
  const spoken = scenes
    .filter((scene) => scene.dialogue.length > 0)
    .map((scene) => {
      const phrases = new Set<string>();
      for (const line of scene.dialogue) phrasesOf(line, phrases);
      return { scene, phrases };
    });

  return (transcript) => {
    const heard = new Set<string>();
    phrasesOf(transcript, heard);
    if (heard.size < MIN_PHRASES) return null;
    let best: { scene: Scene; hits: number } | null = null;
    let second = 0;
    for (const { scene, phrases } of spoken) {
      let hits = 0;
      for (const phrase of heard) if (phrases.has(phrase)) hits += 1;
      if (best === null || hits > best.hits) {
        second = best?.hits ?? 0;
        best = { scene, hits };
      } else if (hits > second) second = hits;
    }
    if (best === null || best.hits === 0) return null;
    const share = best.hits / heard.size;
    const confidence: SceneConfidence | null =
      share >= 0.5 && best.hits >= second * 2
        ? "likely"
        : share >= 0.25 && best.hits >= second * 1.5
          ? "possible"
          : null;
    if (confidence === null) return null;
    return {
      sceneIndex: best.scene.index,
      evidence: "transcript",
      confidence,
      why: `${best.hits.toLocaleString("en-US")} of ${heard.size.toLocaleString("en-US")} spoken phrases match scene ${sceneLabel(best.scene)}'s dialogue.`,
    };
  };
}

export interface SceneSortItem {
  ref: EntryRef;
  name: string;
  isFolder: boolean;
  /** The Scene field from the item's own metadata, if a person filled it in. */
  sceneField?: string | null;
  /** What is said in the clip, when a content index has transcribed it. */
  transcript?: string | null;
  /** A scene a content search proposed for this clip, with its reason. */
  suggestion?: { sceneIndex: number; why: string } | null;
}

/**
 * Proposes a scene folder for each item. The strongest evidence wins: a filled-in Scene
 * field, then the file name, then the words spoken, then a content-search suggestion.
 * Items with no evidence stay where they are and are listed with the reason.
 */
export function planSceneSortRows(
  items: readonly SceneSortItem[],
  scenes: readonly Scene[],
  /** Scene index → that scene's folder name. */
  folderOf: ReadonlyMap<number, string>,
): Pick<SceneSortPlan, "moves" | "unplaced"> {
  const fromTranscript = createTranscriptMatcher(scenes);
  const moves: SceneSortPlan["moves"] = [];
  const unplaced: SceneSortPlan["unplaced"] = [];

  for (const item of items) {
    if (item.isFolder) {
      unplaced.push({ item: item.ref, reason: "Folders are left where they are." });
      continue;
    }
    const field = item.sceneField?.trim() ?? "";
    const transcript = item.transcript?.trim() ?? "";
    const suggested = item.suggestion ?? null;
    const match: SceneMatch | null =
      (field !== "" ? matchSceneFromField(field, scenes) : null) ??
      matchSceneFromName(item.name, scenes) ??
      (transcript !== "" ? fromTranscript(transcript) : null) ??
      (suggested && scenes.some((scene) => scene.index === suggested.sceneIndex)
        ? {
            sceneIndex: suggested.sceneIndex,
            evidence: "content" as const,
            confidence: "possible" as const,
            why: suggested.why.slice(0, 300),
          }
        : null);

    if (!match) {
      unplaced.push({
        item: item.ref,
        reason:
          transcript === ""
            ? "No scene number in its name or Scene field."
            : "No scene number in its name, and what is said doesn't clearly match one scene.",
      });
      continue;
    }
    const folder = folderOf.get(match.sceneIndex);
    if (folder === undefined) {
      unplaced.push({ item: item.ref, reason: "Its scene has no folder." });
      continue;
    }
    moves.push({
      item: item.ref,
      sceneIndex: match.sceneIndex,
      folder,
      evidence: match.evidence,
      confidence: match.confidence,
      why: match.why,
    });
  }
  return { moves, unplaced };
}
