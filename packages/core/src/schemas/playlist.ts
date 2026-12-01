import { z } from "zod";

// A .maidenplaylist file: written by Vault, owned by MaidenPlayer
// (reference/maidenplayer/playlists.js). Paths are absolute on the machine
// that plays them.

export const maidenPlaylistSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1).max(200),
  repeat: z.boolean(),
  /** ISO 8601. */
  modified: z.string(),
  items: z.array(z.object({ path: z.string().min(1).max(4096) })),
});
export type MaidenPlaylist = z.infer<typeof maidenPlaylistSchema>;
