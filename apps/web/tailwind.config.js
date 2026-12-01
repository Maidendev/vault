import path from "node:path";
import { fileURLToPath } from "node:url";
import preset from "../../packages/ui/tailwind.preset.js";

const here = path.dirname(fileURLToPath(import.meta.url));
/** Absolute glob with forward slashes, so it works whatever folder the build runs from. */
const glob = (relative) => path.join(here, relative).replaceAll("\\", "/");

/** @type {import('tailwindcss').Config} */
export default {
  presets: [preset],
  content: [
    glob("index.html"),
    glob("src/**/*.{ts,tsx}"),
    glob("../../packages/ui/src/**/*.{ts,tsx}"),
  ],
};
