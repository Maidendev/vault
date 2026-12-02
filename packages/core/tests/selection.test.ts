import assert from "node:assert/strict";
import { EMPTY_SELECTION, pruneSelection, selectAll, selectItem, type Selection } from "../src";
import { test } from "./_harness";

const order = ["a", "b", "c", "d", "e"];
const plain = { toggle: false, range: false };
const toggle = { toggle: true, range: false };
const range = { toggle: false, range: true };
const both = { toggle: true, range: true };

test("a plain click selects only that item and makes it the anchor", () => {
  const s = selectItem(EMPTY_SELECTION, order, "c", plain);
  assert.deepEqual(s, { paths: ["c"], anchor: "c", focus: "c" });
  const next = selectItem(s, order, "a", plain);
  assert.deepEqual(next.paths, ["a"]);
});

test("Ctrl-click adds and removes single items, always listed in display order", () => {
  let s = selectItem(EMPTY_SELECTION, order, "d", plain);
  s = selectItem(s, order, "b", toggle);
  assert.deepEqual(s.paths, ["b", "d"], "listed in display order, not click order");
  assert.equal(s.anchor, "b");
  s = selectItem(s, order, "d", toggle);
  assert.deepEqual(s.paths, ["b"]);
  s = selectItem(s, order, "b", toggle);
  assert.deepEqual(s.paths, [], "the last item can be switched off");
});

test("Shift-click selects the run from the anchor, either direction, and keeps the anchor", () => {
  let s = selectItem(EMPTY_SELECTION, order, "b", plain);
  s = selectItem(s, order, "d", range);
  assert.deepEqual(s.paths, ["b", "c", "d"]);
  assert.equal(s.anchor, "b");
  s = selectItem(s, order, "a", range);
  assert.deepEqual(s.paths, ["a", "b"], "the range follows the anchor, it doesn't only grow");
  assert.equal(s.focus, "a");
});

test("Ctrl+Shift-click adds a run to what is already selected", () => {
  let s = selectItem(EMPTY_SELECTION, order, "a", plain);
  s = selectItem(s, order, "d", toggle);
  s = selectItem(s, order, "e", both);
  assert.deepEqual(s.paths, ["a", "d", "e"]);
});

test("Shift-click with nothing to extend from selects just that item", () => {
  const s = selectItem(EMPTY_SELECTION, order, "c", range);
  assert.deepEqual(s, { paths: ["c"], anchor: "c", focus: "c" });
});

test("clicking something that isn't shown changes nothing", () => {
  const s = selectItem(EMPTY_SELECTION, order, "zzz", plain);
  assert.equal(s, EMPTY_SELECTION);
});

test("select all, and dropping items that are no longer shown", () => {
  const all = selectAll({ paths: ["b"], anchor: "b", focus: "b" }, order);
  assert.deepEqual(all.paths, order);
  assert.equal(all.focus, "b");
  assert.equal(selectAll(EMPTY_SELECTION, []), EMPTY_SELECTION, "nothing to select");

  const kept: Selection = { paths: ["a", "c"], anchor: "a", focus: "c" };
  assert.equal(pruneSelection(kept, order), kept, "nothing missing: same object back");
  const pruned = pruneSelection(kept, ["a", "b"]);
  assert.deepEqual(pruned, { paths: ["a"], anchor: "a", focus: null });
});
