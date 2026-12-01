import type { EntryRef } from "./schemas/entry";
import { MAX_FAVORITES, type Favorite } from "./schemas/favorite";

/**
 * Where pinned folders are kept. The UI is handed one of these the same way
 * it is handed a Source: a file in the app's data folder on desktop, browser
 * storage on the web.
 */
export interface FavoritesStore {
  load(): Promise<Favorite[]>;
  save(favorites: Favorite[]): Promise<void>;
}

export function sameRef(a: EntryRef, b: EntryRef): boolean {
  return a.sourceId === b.sourceId && a.volumeId === b.volumeId && a.path === b.path;
}

export function isFavorite(favorites: readonly Favorite[], ref: EntryRef): boolean {
  return favorites.some((f) => sameRef(f.ref, ref));
}

/** A new list with `favorite` at the end; unchanged if it's already pinned or the list is full. */
export function addFavorite(favorites: readonly Favorite[], favorite: Favorite): Favorite[] {
  if (isFavorite(favorites, favorite.ref) || favorites.length >= MAX_FAVORITES) {
    return [...favorites];
  }
  return [...favorites, favorite];
}

export function removeFavorite(favorites: readonly Favorite[], ref: EntryRef): Favorite[] {
  return favorites.filter((f) => !sameRef(f.ref, ref));
}

/** Favorites that last until the app closes. The default when no store is given. */
export class MemoryFavoritesStore implements FavoritesStore {
  private favorites: Favorite[] = [];

  load(): Promise<Favorite[]> {
    return Promise.resolve([...this.favorites]);
  }

  save(favorites: Favorite[]): Promise<void> {
    this.favorites = [...favorites];
    return Promise.resolve();
  }
}
