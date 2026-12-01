import { favoritesSchema, type Favorite, type FavoritesStore } from "@maiden-vault/core";

const KEY = "vault.favorites";

/**
 * Pinned folders kept in this browser's storage, for the website until
 * accounts exist. If storage is blocked (a private window) pins last until
 * the tab closes.
 */
export class BrowserFavorites implements FavoritesStore {
  private fallback: Favorite[] = [];

  load(): Promise<Favorite[]> {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw === null) return Promise.resolve([...this.fallback]);
      const parsed = favoritesSchema.safeParse(JSON.parse(raw));
      return Promise.resolve(parsed.success ? parsed.data : []);
    } catch {
      return Promise.resolve([...this.fallback]);
    }
  }

  save(favorites: Favorite[]): Promise<void> {
    this.fallback = [...favorites];
    try {
      window.localStorage.setItem(KEY, JSON.stringify(favorites));
    } catch {
      // Storage is unavailable; the in-memory copy above still holds the list.
    }
    return Promise.resolve();
  }
}
