// @maiden-vault/ui — React components shared by the desktop app and the website.
// Components only ever talk to a Source (packages/core/src/source.ts).

export { VaultApp } from "./VaultApp";
export { AppShell } from "./shell/AppShell";
export { TopBar } from "./shell/TopBar";
export { Sidebar, SidebarSection } from "./shell/Sidebar";
export { VolumeRow } from "./shell/VolumeRow";
export { Inspector } from "./shell/Inspector";
export { Breadcrumb } from "./browse/Breadcrumb";
export { EntryGrid } from "./browse/EntryGrid";
export { useBrowser, type BrowserLocation } from "./browse/useBrowser";
export { MockSource } from "./mock/MockSource";
