// @maiden-vault/ui — React components shared by the desktop app and the website.
// Components only ever talk to a Source (packages/core/src/source.ts).

export { VaultApp } from "./VaultApp";
export type { VaultHost } from "./host";
export { AppShell } from "./shell/AppShell";
export { Workspace, type PanelSpec } from "./shell/Workspace";
export { Splitter } from "./shell/Splitter";
export { TopBar } from "./shell/TopBar";
export { Sidebar, SidebarSection } from "./shell/Sidebar";
export { VolumeRow } from "./shell/VolumeRow";
export { PreviewPanel } from "./shell/PreviewPanel";
export { DetailsPanel } from "./shell/DetailsPanel";
export { Breadcrumb } from "./browse/Breadcrumb";
export { EntryGrid } from "./browse/EntryGrid";
export { useBrowser, type BrowserLocation } from "./browse/useBrowser";
export { MockSource } from "./mock/MockSource";
export { BrowserFavorites } from "./BrowserFavorites";
export { ContextMenu, type MenuItem, type MenuState } from "./shell/ContextMenu";
