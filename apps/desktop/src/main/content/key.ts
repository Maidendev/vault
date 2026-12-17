// Maiden's Twelve Labs key, built into the main process (docs/plan/INTEGRATIONS.md
// section 4, settled 17 Dec 2026).
//
// The key is never in git. The build writes it in place of the name below, from the
// TWELVE_LABS_API_KEY environment variable (a GitHub secret in the release workflow), and
// only into the main-process file: scripts/lib.mjs fails the build if it turns up in the
// preload or the page. A build made without it (a developer's machine, the self-check, the
// tests) has no key, and content search is then off.
//
// Nothing outside src/main/content may import this file. The key is handed to the
// Twelve Labs client and nowhere else: not to the page, IPC, a log, the journal or the
// audit log.

declare const __VAULT_TWELVE_LABS_KEY__: string | undefined;

export function builtInKey(): string | null {
  const key = typeof __VAULT_TWELVE_LABS_KEY__ === "string" ? __VAULT_TWELVE_LABS_KEY__.trim() : "";
  return key === "" ? null : key;
}
