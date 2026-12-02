import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isOnScreen, loadWindowState, saveWindowState } from "../src/main/window-state";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-window-state-test-"));
const file = path.join(dir, "nested", "window-state.json");

try {
  // Nothing saved yet.
  assert.equal(loadWindowState(file), null);

  // Save, then read back, with no temporary file left behind.
  const state = { x: 120, y: 80, width: 1500, height: 920, maximized: true };
  saveWindowState(file, state);
  assert.deepEqual(loadWindowState(file), state);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["window-state.json"]);

  // Negative positions are real (a screen to the left of the main one).
  const left = { x: -1800, y: -40, width: 1200, height: 800, maximized: false };
  saveWindowState(file, left);
  assert.deepEqual(loadWindowState(file), left);

  // Anything that isn't what we wrote is ignored, not trusted.
  for (const bad of [
    "not json",
    "{}",
    JSON.stringify({ version: 2, ...state }),
    JSON.stringify({ version: 1, ...state, width: 10 }),
    JSON.stringify({ version: 1, ...state, x: 1.5 }),
    JSON.stringify({ version: 1, ...state, maximized: "yes" }),
  ]) {
    fs.writeFileSync(file, bad);
    assert.equal(loadWindowState(file), null, bad);
  }

  // Saving into a place that can't be written doesn't throw.
  saveWindowState(path.join(file, "inside-a-file", "state.json"), state);

  // On screen: fully inside, partly off the edge, or on a second screen.
  const main = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 2560, height: 1400 };
  assert.equal(isOnScreen({ x: 100, y: 100, width: 1440, height: 900 }, [main]), true);
  assert.equal(isOnScreen({ x: 1800, y: 100, width: 800, height: 600 }, [main]), true);
  assert.equal(isOnScreen({ x: 2000, y: 100, width: 800, height: 600 }, [main, second]), true);
  // Off screen: the second monitor was unplugged, or the window is mostly out of view.
  assert.equal(isOnScreen({ x: 2000, y: 100, width: 800, height: 600 }, [main]), false);
  assert.equal(isOnScreen({ x: 1900, y: 100, width: 800, height: 600 }, [main]), false);
  assert.equal(isOnScreen({ x: 100, y: 1030, width: 800, height: 600 }, [main]), false);
  assert.equal(isOnScreen({ x: 0, y: 0, width: 800, height: 600 }, []), false);

  console.log("window-state tests passed");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
