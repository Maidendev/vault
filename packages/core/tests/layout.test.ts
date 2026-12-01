import assert from "node:assert/strict";
import {
  DOCK_SIZE,
  MAX_DOCK_SIZE,
  defaultLayout,
  dockOf,
  isHidden,
  movePanel,
  parseLayout,
  setDockSize,
  setPanelHidden,
  setWeights,
  togglePanel,
  visiblePanels,
} from "../src";
import { test } from "./_harness";

test("the default layout: locations left, preview over details on the right", () => {
  const layout = defaultLayout();
  assert.deepEqual(visiblePanels(layout, "left"), ["locations"]);
  assert.deepEqual(visiblePanels(layout, "right"), ["preview", "details"]);
  assert.deepEqual(visiblePanels(layout, "bottom"), []);
  assert.equal(dockOf(layout, "preview"), "right");
});

test("moving the preview under the files", () => {
  const before = defaultLayout();
  const after = movePanel(before, "preview", "bottom");
  assert.deepEqual(visiblePanels(after, "bottom"), ["preview"]);
  assert.deepEqual(visiblePanels(after, "right"), ["details"]);
  assert.equal(dockOf(after, "preview"), "bottom");
  // The layout passed in is untouched.
  assert.deepEqual(visiblePanels(before, "right"), ["preview", "details"]);
});

test("moving into a dock that already has panels shares it equally", () => {
  let layout = setWeights(defaultLayout(), { preview: 5, details: 1 });
  layout = movePanel(layout, "locations", "right");
  assert.deepEqual(visiblePanels(layout, "right"), ["preview", "details", "locations"]);
  assert.equal(layout.weights.preview, 1);
  assert.equal(layout.weights.details, 1);
  assert.equal(layout.weights.locations, 1);
});

test("dropping a panel on the edge it's on moves it to the end and keeps its shares", () => {
  const layout = setWeights(defaultLayout(), { preview: 3 });
  const after = movePanel(layout, "preview", "right");
  assert.deepEqual(visiblePanels(after, "right"), ["details", "preview"]);
  assert.equal(after.weights.preview, 3);
});

test("hiding keeps a panel's place; moving a hidden panel shows it", () => {
  let layout = setPanelHidden(defaultLayout(), "preview", true);
  assert.equal(isHidden(layout, "preview"), true);
  assert.deepEqual(visiblePanels(layout, "right"), ["details"]);
  assert.equal(dockOf(layout, "preview"), "right");
  layout = togglePanel(layout, "preview");
  assert.deepEqual(visiblePanels(layout, "right"), ["preview", "details"]);
  layout = setPanelHidden(setPanelHidden(layout, "preview", true), "preview", true);
  assert.deepEqual(layout.hidden, ["preview"]);
  assert.equal(isHidden(movePanel(layout, "preview", "top"), "preview"), false);
});

test("sizes and shares stay in range", () => {
  const layout = defaultLayout();
  assert.equal(setDockSize(layout, "left", 5).docks.left.size, DOCK_SIZE.left.min);
  assert.equal(setDockSize(layout, "left", 1e9).docks.left.size, MAX_DOCK_SIZE);
  assert.equal(setDockSize(layout, "bottom", 250.6).docks.bottom.size, 251);
  assert.equal(setWeights(layout, { preview: -4 }).weights.preview, 0.1);
  assert.equal(setWeights(layout, { preview: Number.NaN }).weights.preview, 1.4);
});

test("a saved layout comes back; a damaged one is replaced", () => {
  const moved = movePanel(defaultLayout(), "preview", "bottom");
  assert.deepEqual(parseLayout(JSON.parse(JSON.stringify(moved))), moved);

  assert.deepEqual(parseLayout(null), defaultLayout());
  assert.deepEqual(parseLayout("nonsense"), defaultLayout());
  assert.deepEqual(parseLayout({ version: 2 }), defaultLayout());

  // A panel in two docks, and a panel in none.
  const twice = defaultLayout();
  twice.docks.left.panels = ["locations", "preview"];
  assert.deepEqual(parseLayout(twice), defaultLayout());
  const missing = defaultLayout();
  missing.docks.right.panels = ["details"];
  assert.deepEqual(parseLayout(missing), defaultLayout());

  // Out-of-range sizes are repaired, not rejected.
  const wild = defaultLayout();
  wild.docks.left.size = 3;
  wild.docks.right.size = 99999;
  wild.weights.details = 0;
  const repaired = parseLayout(wild);
  assert.equal(repaired.docks.left.size, DOCK_SIZE.left.min);
  assert.equal(repaired.docks.right.size, MAX_DOCK_SIZE);
  assert.equal(repaired.weights.details, 0.1);
});
