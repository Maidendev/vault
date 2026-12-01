import type { Favorite } from "@maiden-vault/core";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FavoritesFileStore } from "../src/main/favorites";

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vault-favorites-test-"));
const file = path.join(dir, "nested", "favorites.json");
const store = new FavoritesFileStore(file);
const dailies: Favorite = {
  ref: { sourceId: "local", volumeId: "win-1A2B3C4D", path: "Projects/Dailies" },
  name: "Dailies",
};

try {
  // No file yet.
  assert.deepEqual(await store.load(), []);

  // Save makes the folder, writes the file, leaves no temporary file behind.
  await store.save([dailies]);
  assert.deepEqual(await store.load(), [dailies]);
  assert.deepEqual(await fs.readdir(path.dirname(file)), ["favorites.json"]);
  assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), {
    version: 1,
    favorites: [dailies],
  });

  // A second store on the same file sees it (the app was restarted).
  assert.deepEqual(await new FavoritesFileStore(file).load(), [dailies]);

  // Saving replaces the list.
  await store.save([]);
  assert.deepEqual(await store.load(), []);

  // A damaged or tampered file reads as empty instead of crashing the app.
  await fs.writeFile(file, "{ not json");
  assert.deepEqual(await store.load(), []);
  await fs.writeFile(
    file,
    JSON.stringify({
      version: 1,
      favorites: [{ ref: { sourceId: "local", volumeId: "v", path: "../../Windows" }, name: "x" }],
    }),
  );
  assert.deepEqual(await store.load(), []);
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}
