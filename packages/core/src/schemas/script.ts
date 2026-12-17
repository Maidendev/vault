import { z } from "zod";
import { entryRefSchema } from "./entry";

// A script (screenplay) attached to a folder, read into scenes. Vault uses it for two
// things: making one folder per scene, and proposing which scene each shot belongs to.
// Both are plans a person reads and approves; nothing here touches a disk.

export const SCRIPT_FORMATS = ["fountain", "fdx"] as const;
export type ScriptFormat = (typeof SCRIPT_FORMATS)[number];

/** The most text read from one script file (a feature script is about 200 KB). */
export const MAX_SCRIPT_CHARS = 5_000_000;
export const MAX_SCENES = 2000;

export const SCENE_SETTINGS = ["INT", "EXT", "INT/EXT", "OTHER"] as const;
export type SceneSetting = (typeof SCENE_SETTINGS)[number];

export const sceneSchema = z.object({
  /** Place in the script, counted from 1. */
  index: z.number().int().min(1).max(MAX_SCENES),
  /** The scene number as the script prints it ("14", "14A"); null when the script isn't numbered. */
  number: z.string().min(1).max(16).nullable(),
  /** "INT. HARBOR OFFICE - NIGHT". */
  heading: z.string().min(1).max(300),
  setting: z.enum(SCENE_SETTINGS),
  location: z.string().max(300),
  timeOfDay: z.string().max(80).nullable(),
  /** What happens: the writer's synopsis lines if there are any, otherwise the action lines, shortened. */
  summary: z.string().max(2000),
  characters: z.array(z.string().min(1).max(80)).max(200),
  /** The spoken lines, for matching against what is said in a clip. */
  dialogue: z.array(z.string().min(1).max(1000)).max(1000),
});
export type Scene = z.infer<typeof sceneSchema>;

export const scriptSchema = z.object({
  title: z.string().max(300).nullable(),
  format: z.enum(SCRIPT_FORMATS),
  scenes: z.array(sceneSchema).max(MAX_SCENES),
});
export type Script = z.infer<typeof scriptSchema>;

/** What reading a script gives back: the scenes, and anything the person should know about the read. */
export const parsedScriptSchema = z.object({
  script: scriptSchema,
  warnings: z.array(z.string().max(300)).max(20),
});
export type ParsedScript = z.infer<typeof parsedScriptSchema>;

// One folder per scene. "exists" means a folder of that name is already there and is
// used as it is; "invalid" means no usable name could be made for that scene.
export const SCENE_FOLDER_STATUSES = ["create", "exists", "invalid"] as const;

export const sceneFolderRowSchema = z.object({
  sceneIndex: z.number().int().min(1).max(MAX_SCENES),
  name: z.string().max(255),
  status: z.enum(SCENE_FOLDER_STATUSES),
  reason: z.string().max(300).nullable(),
});
export type SceneFolderRow = z.infer<typeof sceneFolderRowSchema>;

export const sceneFolderPlanSchema = z.object({
  /** The folder the scene folders go into. */
  parent: entryRefSchema,
  rows: z.array(sceneFolderRowSchema).max(MAX_SCENES),
});
export type SceneFolderPlan = z.infer<typeof sceneFolderPlanSchema>;

// Which scene a shot belongs to, and how Vault came to think so. "name" and "metadata"
// read a scene number; "transcript" compares what is said in the clip with the scene's
// dialogue; "content" is a content-search match on what the scene describes.
export const SCENE_EVIDENCE = ["metadata", "name", "transcript", "content"] as const;
export type SceneEvidence = (typeof SCENE_EVIDENCE)[number];
export const SCENE_CONFIDENCE = ["exact", "likely", "possible"] as const;
export type SceneConfidence = (typeof SCENE_CONFIDENCE)[number];

// A script attached to a folder: the folder holds that script's scene folders. Kept in the
// app's own data folder (`scripts.json`), never beside the person's files.
export const MAX_SCRIPT_ATTACHMENTS = 500;
export const scriptAttachmentSchema = z.object({
  /** The folder the scene folders are in. */
  folder: entryRefSchema,
  /** The script file. */
  script: entryRefSchema,
  /** The folder name pattern that was used, so the same names are found again. */
  template: z.string().min(1).max(200),
  title: z.string().max(300).nullable(),
  sceneCount: z.number().int().min(0).max(MAX_SCENES),
  /** ISO 8601. */
  attachedAt: z.string(),
});
export type ScriptAttachment = z.infer<typeof scriptAttachmentSchema>;
export const scriptAttachmentsSchema = z.array(scriptAttachmentSchema).max(MAX_SCRIPT_ATTACHMENTS);
export const scriptAttachmentsFileSchema = z.object({
  version: z.literal(1),
  attachments: scriptAttachmentsSchema,
});

export const MAX_SORT_ITEMS = 5000;

export const sceneSortPlanSchema = z.object({
  parent: entryRefSchema,
  moves: z
    .array(
      z.object({
        item: entryRefSchema,
        sceneIndex: z.number().int().min(1).max(MAX_SCENES),
        /** The scene folder's name inside `parent`. */
        folder: z.string().min(1).max(255),
        evidence: z.enum(SCENE_EVIDENCE),
        confidence: z.enum(SCENE_CONFIDENCE),
        /** The reason in words, shown beside the row. */
        why: z.string().max(300),
      }),
    )
    .max(MAX_SORT_ITEMS),
  /** Left where they are, with the reason. */
  unplaced: z
    .array(z.object({ item: entryRefSchema, reason: z.string().max(300) }))
    .max(MAX_SORT_ITEMS),
});
export type SceneSortPlan = z.infer<typeof sceneSortPlanSchema>;
