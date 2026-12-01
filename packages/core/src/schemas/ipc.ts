import { z } from "zod";
import { entryRefSchema } from "./entry";
import { favoritesSchema } from "./favorite";
import { listOptionsSchema, listPageSchema } from "./listing";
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

// Reveal and copy-path name one file or folder; the main process turns the
// reference into a path on a connected drive, or refuses it.
export const entryActionRequestSchema = entryRefSchema;
export const entryActionResponseSchema = z.literal(true);

// Favorites (pinned folders) are app preferences, not part of a Source.
export const getFavoritesResponseSchema = favoritesSchema;
export const setFavoritesRequestSchema = favoritesSchema;
export const setFavoritesResponseSchema = z.literal(true);
