import { z } from "zod";
import { entryRefSchema } from "./entry";

// Favorites: folders a person pinned to the sidebar. A favorite points at a
// folder by its ref, so it survives the drive coming back under another
// letter, and simply shows as offline while the drive is away.

export const favoriteSchema = z.object({
  ref: entryRefSchema,
  /** The folder's name when it was pinned; shown in the sidebar. */
  name: z.string().min(1).max(1024),
});
export type Favorite = z.infer<typeof favoriteSchema>;

export const MAX_FAVORITES = 200;
export const favoritesSchema = z.array(favoriteSchema).max(MAX_FAVORITES);

/** favorites.json in the desktop app's own data folder. */
export const favoritesFileSchema = z.object({
  version: z.literal(1),
  favorites: favoritesSchema,
});
export type FavoritesFile = z.infer<typeof favoritesFileSchema>;
