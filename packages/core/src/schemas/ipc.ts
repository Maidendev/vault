import { z } from "zod";
import { entryRefSchema } from "./entry";
import { favoritesSchema } from "./favorite";
import {
  listOptionsSchema,
  listPageSchema,
  playOptionsSchema,
  playbackPlanSchema,
} from "./listing";
import { journalEntrySchema } from "./journal";
import { mediaInfoSchema } from "./media";
import { renamePlanRowSchema, renamePlanSchema, renameRuleSchema } from "./rename";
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
