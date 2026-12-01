import assert from "node:assert/strict";
import {
  MAX_FAVORITES,
  MemoryFavoritesStore,
  addFavorite,
  favoritesFileSchema,
  favoritesSchema,
  isFavorite,
  removeFavorite,
  sameRef,
  type Favorite,
} from "../src";
import { test } from "./_harness";

const fav = (path: string, volumeId = "win-1A2B3C4D"): Favorite => ({
  ref: { sourceId: "local", volumeId, path },
  name: path.slice(path.lastIndexOf("/") + 1),
});

test("pinning adds once, at the end", () => {
  let list: Favorite[] = [];
  list = addFavorite(list, fav("Projects/Dailies"));
  list = addFavorite(list, fav("Projects/Deliverables"));
  list = addFavorite(list, fav("Projects/Dailies"));
  assert.deepEqual(
    list.map((f) => f.name),
    ["Dailies", "Deliverables"],
  );
  assert.equal(isFavorite(list, fav("Projects/Dailies").ref), true);
  assert.equal(isFavorite(list, fav("Projects/Dailies", "win-OTHER").ref), false);
});

test("the same path on another drive is a different favorite", () => {
  assert.equal(sameRef(fav("a").ref, fav("a").ref), true);
  assert.equal(sameRef(fav("a").ref, fav("a", "win-OTHER").ref), false);
  const list = addFavorite([fav("a")], fav("a", "win-OTHER"));
  assert.equal(list.length, 2);
});

test("removing, and never changing the list passed in", () => {
  const list = [fav("a"), fav("b")];
  const after = removeFavorite(list, fav("a").ref);
  assert.deepEqual(
    after.map((f) => f.name),
    ["b"],
  );
  assert.equal(list.length, 2);
  assert.notEqual(addFavorite(list, fav("a")), list);
});

test("the list is capped", () => {
  let list: Favorite[] = [];
  for (let i = 0; i < MAX_FAVORITES + 5; i += 1) list = addFavorite(list, fav(`f${i}`));
  assert.equal(list.length, MAX_FAVORITES);
  assert.equal(favoritesSchema.safeParse(list).success, true);
  assert.equal(favoritesSchema.safeParse([...list, fav("one too many")]).success, false);
});

test("the file on disk", () => {
  assert.equal(favoritesFileSchema.safeParse({ version: 1, favorites: [fav("a")] }).success, true);
  assert.equal(favoritesFileSchema.safeParse({ version: 2, favorites: [] }).success, false);
  assert.equal(
    favoritesFileSchema.safeParse({
      version: 1,
      favorites: [{ ref: { sourceId: "local", volumeId: "v", path: "../escape" }, name: "x" }],
    }).success,
    false,
  );
  assert.equal(
    favoritesFileSchema.safeParse({ version: 1, favorites: [{ ...fav("a"), name: "" }] }).success,
    false,
  );
});

const store = new MemoryFavoritesStore();
assert.deepEqual(await store.load(), []);
await store.save([fav("a")]);
assert.deepEqual(await store.load(), [fav("a")]);
