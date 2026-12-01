import { favoritesFileSchema, type Favorite, type FavoritesFile } from "@maiden-vault/core";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Pinned folders, kept in favorites.json in the app's own data folder (never
 * on a media drive). The file is parsed with the core schema on the way in;
 * one that can't be read counts as "no favorites" and is left alone until the
 * next save replaces it.
 */
export class FavoritesFileStore {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async load(): Promise<Favorite[]> {
    let text: string;
    try {
      text = await fs.readFile(this.file, "utf8");
    } catch {
      return [];
    }
    try {
      const parsed = favoritesFileSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data.favorites : [];
    } catch {
      return [];
    }
  }

  /** Written to a temporary file first, then moved into place, so a crash can't leave half a file. */
  async save(favorites: Favorite[]): Promise<void> {
    const content: FavoritesFile = { version: 1, favorites };
    const temp = `${this.file}.tmp`;
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(temp, JSON.stringify(content, null, 2), "utf8");
    await fs.rename(temp, this.file);
  }
}
