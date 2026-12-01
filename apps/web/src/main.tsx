import "@maiden-vault/ui/styles.css";
import { BrowserFavorites, MockSource, VaultApp } from "@maiden-vault/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// The website shows the same UI as the desktop app. Until CloudSource exists
// (Phase 5) it runs on MockSource: sample drives and folders, nothing real.

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <VaultApp source={new MockSource()} favorites={new BrowserFavorites()} />
  </StrictMode>,
);
