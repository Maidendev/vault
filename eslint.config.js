import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/node_modules/**",
    "**/dist/**",
    "**/out/**",
    "**/release/**",
    "reference/**",
    "design/**",
    "docs/**",
    "Maiden Vault Designs/**",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    // packages/core is pure TypeScript: no Node, no DOM, no React.
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "os", "child_process"],
              message: "core has no Node imports.",
            },
            {
              group: ["electron", "react", "react-dom"],
              message: "core has no UI or Electron imports.",
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", "window", "document", "process", "Buffer"],
    },
  },
  {
    // The UI only talks to a Source: no fs, no Electron, no fetch from components.
    files: ["packages/ui/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: { globals: globals.browser },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "electron"],
              message: "The UI only talks to a Source.",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "The UI only talks to a Source." },
      ],
    },
  },
  {
    files: ["apps/*/src/renderer/**/*.{ts,tsx}", "apps/web/src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: [
      "**/*.js",
      "**/*.mjs",
      "scripts/**",
      "apps/desktop/scripts/**",
      "apps/desktop/src/main/**",
      "apps/desktop/src/preload/**",
      "**/tests/**",
    ],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
