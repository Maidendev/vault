import { SourceError, type Favorite, type FavoritesStore } from "@maiden-vault/core";
import type { VaultBridge } from "../shared/bridge";

/** Pinned folders, kept by the main process in the app's data folder. */
export class LocalFavorites implements FavoritesStore {
  private readonly bridge: VaultBridge;

  constructor(bridge: VaultBridge) {
    this.bridge = bridge;
  }

  async load(): Promise<Favorite[]> {
    const result = await this.bridge.getFavorites();
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
    return result.value;
  }

  async save(favorites: Favorite[]): Promise<void> {
    const result = await this.bridge.setFavorites(favorites);
    if (!result.ok) throw new SourceError(result.error.code, result.error.message);
  }
}
