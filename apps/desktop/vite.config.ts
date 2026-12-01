import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The renderer (the window's page). The main and preload scripts are built by
// scripts/lib.mjs, each as a single CommonJS file.
export default defineConfig({
  // Relative asset URLs, so the build loads from vault-app://renderer/.
  base: "./",
  plugins: [react()],
  build: {
    outDir: "dist/renderer",
    emptyOutDir: true,
    sourcemap: true,
    target: "chrome130",
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
