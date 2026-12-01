import "@maiden-vault/ui/styles.css";
import { VaultApp } from "@maiden-vault/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LocalSource } from "./LocalSource";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

const bridge = window.vault;

createRoot(root).render(
  <StrictMode>
    {bridge ? (
      <VaultApp source={new LocalSource(bridge)} />
    ) : (
      <p className="p-10 text-muted-foreground" role="alert">
        Maiden Vault couldn't reach this computer's files. Close the app and open it again.
      </p>
    )}
  </StrictMode>,
);
