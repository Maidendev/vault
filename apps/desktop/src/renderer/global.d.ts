import type { VaultBridge } from "../shared/bridge";

declare global {
  interface Window {
    /** Put there by the preload script; missing if the page is opened outside the app. */
    vault?: VaultBridge;
  }
}

export {};
