import { z } from "zod";
import { entryRefSchema } from "./entry";
import { favoritesSchema } from "./favorite";
import {
  listOptionsSchema,
  listPageSchema,
  playOptionsSchema,
  playbackPlanSchema,
} from "./listing";
import { CONTENT_CONTROLS, contentEstimateSchema, contentStatusSchema } from "./content";
import { INDEXING_ACTIONS, indexedFoldersSchema } from "./indexing";
import { journalEntrySchema } from "./journal";
import { mediaInfoSchema } from "./media";
import { renamePlanRowSchema, renamePlanSchema, renameRuleSchema } from "./rename";
import {
  MAX_SORT_ITEMS,
  sceneFolderPlanSchema,
  sceneSortPlanSchema,
  scriptAttachmentsSchema,
} from "./script";
import { searchQuerySchema } from "./search";
import { sequenceInfoSchema } from "./sequence";
import { volumeSchema } from "./volume";

// The desktop IPC contract: one channel per Source method. Both sides parse
// every payload with these schemas. Failures travel as data (an error
// envelope), never as a thrown exception across the process boundary.

export const IPC_CHANNELS = {
  listVolumes: "vault:listVolumes",
  list: "vault:list",
  getFavorites: "vault:getFavorites",
  setFavorites: "vault:setFavorites",
  /** Main → renderer, no payload: the set of volumes changed, ask again. */
  volumesChanged: "vault:volumesChanged",
  /** Show a file or folder in the system's file manager. */
  reveal: "vault:reveal",
  /** Put a file or folder's full path on the clipboard. */
  copyPath: "vault:copyPath",
  /** Main → renderer: the person chose a menu item. Payload is a MenuCommand. */
  menuCommand: "vault:menuCommand",
  /** Renderer → main, no reply: what is on screen now. Payload is a MenuState. */
  menuState: "vault:menuState",
  /** Open a file in its default app. */
  open: "vault:open",
  /** The apps that can open a file. */
  openWithList: "vault:openWithList",
  /** Open a file with one of those apps. */
  openWith: "vault:openWith",
  /** Let the person pick any app, then open the file with it. */
  chooseApp: "vault:chooseApp",
  /** Zip files into a new archive beside them. */
  compress: "vault:compress",
  /** Copy files dropped on a folder into it, after the person confirms. */
  copyIn: "vault:copyIn",
  /** Renderer → main, no reply: begin dragging files out to other apps. Payload is a StartDragRequest. */
  startDrag: "vault:startDrag",
  /** Main → renderer: progress or a result worth showing. Payload is a Notice. */
  notice: "vault:notice",
  /** How to play a file or image sequence; starts making a proxy when one is needed. */
  playable: "vault:playable",
  /** The run of numbered frames around an image file, or null if it stands alone. */
  sequence: "vault:sequence",
  /** Everything inside a media file: codec, size, frame rate, audio, timecode. */
  probe: "vault:probe",
  /** Find files and folders by name inside a folder and everything under it. */
  search: "vault:search",
  /** Work out what a batch rename would do. Never touches the disk. */
  planRename: "vault:planRename",
  /** Carry out a rename plan the person has seen and approved. */
  applyRename: "vault:applyRename",
  /** Copy or move items (any drive to any drive), after the person confirms. */
  transfer: "vault:transfer",
  /** Move items to the Recycle Bin / Trash, after the person confirms. */
  trashItems: "vault:trashItems",
  /** Main → renderer: how a copy, move or delete is going. Payload is a TransferProgress. */
  transferProgress: "vault:transferProgress",
  /** Renderer → main, no reply: pause, resume or cancel the running transfer. */
  transferControl: "vault:transferControl",
  /** Copy or move items into a new folder, after the person confirms. */
  collect: "vault:collect",
  /** Let the person pick a folder in the system's own dialog. */
  chooseFolder: "vault:chooseFolder",
  /** The scripts attached to folders. */
  scriptAttachments: "vault:scriptAttachments",
  /** Stop treating a folder as a script's scene folder. Changes nothing on the drive. */
  detachScript: "vault:detachScript",
  /** Read a script and work out one folder per scene. Changes nothing. */
  planSceneFolders: "vault:planSceneFolders",
  /** Make the scene folders of a plan the person has seen, and attach the script. */
  applySceneFolders: "vault:applySceneFolders",
  /** Work out which scene folder each shot belongs in. Changes nothing. */
  planSceneSort: "vault:planSceneSort",
  /** Move the shots the person approved into their scene folders. */
  applySceneSort: "vault:applySceneSort",
  /** The folders and drives Indexing is switched on for, and how each is doing. */
  indexedFolders: "vault:indexedFolders",
  /** Switch Indexing on, pause it, or stop it for one folder or drive. Touches no files. */
  setIndexing: "vault:setIndexing",
  /** Content search: is it part of this copy, and how sending is going. */
  contentStatus: "vault:contentStatus",
  /** What sending a folder's clips to Twelve Labs would mean. Sends nothing. */
  contentEstimate: "vault:contentEstimate",
  /** The person read the estimate and pressed Send. */
  contentSend: "vault:contentSend",
  /** Pause or resume sending, or try the failed clips again. */
  contentControl: "vault:contentControl",
} as const;

export const SOURCE_ERROR_CODES = [
  "invalid",
  "notFound",
  "denied",
  "offline",
  "notImplemented",
  "internal",
] as const;
export type SourceErrorCode = (typeof SOURCE_ERROR_CODES)[number];

export const ipcErrorSchema = z.object({
  code: z.enum(SOURCE_ERROR_CODES),
  message: z.string().max(2000),
});
export type IpcError = z.infer<typeof ipcErrorSchema>;

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcError };

export function ipcResultSchema<T extends z.ZodTypeAny>(value: T) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), value }),
    z.object({ ok: z.literal(false), error: ipcErrorSchema }),
  ]);
}

export const listVolumesResponseSchema = z.array(volumeSchema).max(512);

export const listRequestSchema = z.object({ dir: entryRefSchema, opts: listOptionsSchema });
export type ListRequest = z.infer<typeof listRequestSchema>;

export const listResponseSchema = listPageSchema;

// Playing: the page names a file by EntryRef and says what it wants; the main
// process decides between the file itself and a proxy, and answers with an address.
export const playableRequestSchema = z.object({ ref: entryRefSchema, opts: playOptionsSchema });
export type PlayableRequest = z.infer<typeof playableRequestSchema>;
export const playableResponseSchema = playbackPlanSchema;

// What is inside a file, for the Details panel.
export const probeRequestSchema = entryRefSchema;
export const probeResponseSchema = mediaInfoSchema;

export const sequenceRequestSchema = entryRefSchema;
export const sequenceResponseSchema = sequenceInfoSchema.nullable();

// Reveal and copy-path name one file or folder; the main process turns the
// reference into a path on a connected drive, or refuses it.
export const entryActionRequestSchema = entryRefSchema;
export const entryActionResponseSchema = z.literal(true);

// Opening, zipping, dropping in and dragging out. Every one names items by
// EntryRef (never by path) except a drop, whose sources are paths on this
// computer; the main process checks each one before it reads anything.
export const openWithAppSchema = z.object({
  /** Opaque to the page: only ids the main process listed are accepted back. */
  id: z.string().min(1).max(600),
  name: z.string().min(1).max(200),
});
export type OpenWithApp = z.infer<typeof openWithAppSchema>;
export const openWithListResponseSchema = z.array(openWithAppSchema).max(40);
export const openWithRequestSchema = z.object({
  ref: entryRefSchema,
  appId: z.string().min(1).max(600),
});

export const MAX_ITEMS_PER_ACTION = 500;
export const compressRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_ITEMS_PER_ACTION),
});
/** Where the archive ended up (its name may differ from the plan if that name was taken). */
export const compressResponseSchema = z.object({ ref: entryRefSchema });

export const MAX_DROPPED_PATHS = 5000;
export const copyInRequestSchema = z.object({
  /** The folder dropped onto. */
  dest: entryRefSchema,
  paths: z.array(z.string().min(1).max(4096)).min(1).max(MAX_DROPPED_PATHS),
});
export const copyInResponseSchema = z.object({
  status: z.enum(["copied", "cancelled"]),
  count: z.number().int().min(0),
});

export const startDragRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_ITEMS_PER_ACTION),
});

// Copy, move and delete. Items are named by EntryRef, never by path. Nothing happens
// until the main process has asked the person (a native dialog listing what will change).
export const TRANSFER_MODES = ["copy", "move"] as const;
export type TransferMode = (typeof TRANSFER_MODES)[number];

export const transferRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_ITEMS_PER_ACTION),
  /** The folder the items go into. */
  dest: entryRefSchema,
  mode: z.enum(TRANSFER_MODES),
});
export type TransferRequest = z.infer<typeof transferRequestSchema>;
export const transferResponseSchema = z.object({
  status: z.enum(["done", "cancelled"]),
  /** Items that were completely copied or moved. */
  count: z.number().int().min(0),
});

// Collect: gather items (search results, a selection) into one new folder. The page names
// the folder and the place; the main process checks both, lists what will happen and asks.
/** As many as a search can return. */
export const MAX_COLLECT_ITEMS = 1000;
export const collectRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_COLLECT_ITEMS),
  /** The folder the new folder is made in. */
  parent: entryRefSchema,
  /** The new folder's name. If it is taken, "_2" is added. */
  name: z.string().min(1).max(200),
  mode: z.enum(TRANSFER_MODES),
});
export type CollectRequest = z.infer<typeof collectRequestSchema>;
export const collectResponseSchema = z.object({
  status: z.enum(["done", "cancelled"]),
  /** Items that were completely copied or moved. */
  count: z.number().int().min(0),
  /** The folder that was made; null when the person said no. */
  folder: entryRefSchema.nullable(),
});
export type CollectResponse = z.infer<typeof collectResponseSchema>;

/** A folder picked in the system's dialog: where it is, and its full path to show. */
export const chosenFolderSchema = z.object({
  ref: entryRefSchema,
  label: z.string().max(4096),
});
export type ChosenFolder = z.infer<typeof chosenFolderSchema>;
export const chooseFolderResponseSchema = chosenFolderSchema.nullable();

// Scripts and scene folders. Two plans, each read by the person before anything changes:
// one folder per scene, then which scene folder each shot goes into. The main process
// works both plans out again when asked to carry them out, and refuses one that has gone stale.
export const planSceneFoldersRequestSchema = z.object({
  script: entryRefSchema,
  /** The folder the scene folders go into. */
  parent: entryRefSchema,
  template: z.string().max(200),
});
export const planSceneFoldersResponseSchema = z.object({
  title: z.string().max(300).nullable(),
  sceneCount: z.number().int().min(0),
  warnings: z.array(z.string().max(300)).max(20),
  plan: sceneFolderPlanSchema,
});
export type SceneFoldersPreview = z.infer<typeof planSceneFoldersResponseSchema>;

export const applySceneFoldersRequestSchema = z.object({
  script: entryRefSchema,
  template: z.string().min(1).max(200),
  plan: sceneFolderPlanSchema,
});
export const applySceneFoldersResponseSchema = z.object({
  created: z.number().int().min(0),
  /** Scene folders that were already there and are used as they are. */
  existing: z.number().int().min(0),
});
export type SceneFoldersResult = z.infer<typeof applySceneFoldersResponseSchema>;

export const planSceneSortRequestSchema = z.object({
  /** A folder with a script attached. */
  parent: entryRefSchema,
  /** The items to sort; null = every file directly in `parent`. */
  refs: z.array(entryRefSchema).min(1).max(MAX_SORT_ITEMS).nullable(),
});
export const planSceneSortResponseSchema = sceneSortPlanSchema.extend({
  /** Scenes of the script that have no folder yet, so nothing can be sorted into them. */
  missingFolders: z.number().int().min(0),
});
export type SceneSortPreview = z.infer<typeof planSceneSortResponseSchema>;

export const applySceneSortRequestSchema = z.object({
  parent: entryRefSchema,
  /** The rows the person left ticked. */
  moves: z
    .array(z.object({ item: entryRefSchema, folder: z.string().min(1).max(255) }))
    .min(1)
    .max(MAX_SORT_ITEMS),
});
export const applySceneSortResponseSchema = z.object({
  moved: z.number().int().min(0),
  /** Items that got "_2" because their name was taken in the scene folder. */
  renamed: z.number().int().min(0),
});
export type SceneSortResult = z.infer<typeof applySceneSortResponseSchema>;

export const scriptAttachmentsResponseSchema = scriptAttachmentsSchema;
/** The folder to detach the script from. */
export const detachScriptRequestSchema = entryRefSchema;

export const indexedFoldersResponseSchema = indexedFoldersSchema;
export const setIndexingRequestSchema = z.object({
  folder: entryRefSchema,
  action: z.enum(INDEXING_ACTIONS),
});
/** The whole list as it is after the change. */
export const setIndexingResponseSchema = indexedFoldersSchema;

export const contentStatusResponseSchema = contentStatusSchema;
export const contentFolderRequestSchema = z.object({ folder: entryRefSchema });
export const contentEstimateResponseSchema = contentEstimateSchema;
export const contentSendResponseSchema = z.object({ queued: z.number().int().min(0) });
export const contentControlRequestSchema = z.object({ action: z.enum(CONTENT_CONTROLS) });

export const trashItemsRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_ITEMS_PER_ACTION),
});
export const trashItemsResponseSchema = z.object({
  status: z.enum(["trashed", "cancelled"]),
  count: z.number().int().min(0),
});

export const TRANSFER_KINDS = ["copy", "move", "trash"] as const;
export const TRANSFER_PHASES = [
  "preparing",
  "running",
  "paused",
  "done",
  "cancelled",
  "error",
] as const;
export const transferProgressSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(TRANSFER_KINDS),
  phase: z.enum(TRANSFER_PHASES),
  /** Where from and where to, as people would say it (a drive or folder name). */
  from: z.string().max(300),
  to: z.string().max(300),
  /** The file being worked on now. */
  current: z.string().max(500),
  /** Files, counted the way Explorer counts them. */
  itemsDone: z.number().int().min(0),
  itemsTotal: z.number().int().min(0),
  bytesDone: z.number().min(0),
  bytesTotal: z.number().min(0),
  bytesPerSecond: z.number().min(0),
  /** Null when it can't be told yet. */
  secondsLeft: z.number().min(0).nullable(),
  /** The result in words, once the phase is done, cancelled or error. */
  message: z.string().max(500),
});
export type TransferProgress = z.infer<typeof transferProgressSchema>;

export const transferControlSchema = z.object({
  id: z.string().min(1).max(64),
  action: z.enum(["pause", "resume", "cancel"]),
});
export type TransferControl = z.infer<typeof transferControlSchema>;

export const noticeSchema = z.object({
  text: z.string().max(500),
  tone: z.enum(["progress", "done", "error"]),
  /** Folder listings should be read again: something changed on disk. */
  refresh: z.boolean(),
});
export type Notice = z.infer<typeof noticeSchema>;

// Search by name, and batch rename in two steps: a plan the person reads (nothing
// changes), then applying that same plan.
export const searchRequestSchema = searchQuerySchema;
export const searchResponseSchema = listPageSchema;

export const planRenameRequestSchema = z.object({
  refs: z.array(entryRefSchema).min(1).max(MAX_ITEMS_PER_ACTION),
  rule: renameRuleSchema,
});
export const planRenameResponseSchema = renamePlanSchema;

export const applyRenameRequestSchema = z.object({
  rows: z.array(renamePlanRowSchema).min(1).max(MAX_ITEMS_PER_ACTION),
});
export const applyRenameResponseSchema = journalEntrySchema;

export const undoLastResponseSchema = z.object({
  status: z.enum(["undone", "nothing", "cancelled"]),
  count: z.number().int().min(0),
});

// Favorites (pinned folders) are app preferences, not part of a Source.
export const getFavoritesResponseSchema = favoritesSchema;
export const setFavoritesRequestSchema = favoritesSchema;
export const setFavoritesResponseSchema = z.literal(true);
