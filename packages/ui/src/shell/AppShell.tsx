import type { Layout, PanelId } from "@maiden-vault/core";
import type { ReactNode } from "react";
import { Workspace, type PanelSpec } from "./Workspace";

interface AppShellProps {
  topBar: ReactNode;
  layout: Layout;
  onLayout: (update: (layout: Layout) => Layout) => void;
  panels: Record<PanelId, PanelSpec>;
  /** The Files area, in the middle. */
  children: ReactNode;
}

/**
 * The frame every screen sits in: the top bar over the workspace. The
 * Locations, Preview and Details panels start on the left and right of the
 * Files area, and can be dragged to any edge, resized, hidden and brought
 * back (see Workspace).
 */
export function AppShell({ topBar, layout, onLayout, panels, children }: AppShellProps) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {topBar}
      <Workspace layout={layout} onLayout={onLayout} panels={panels}>
        {children}
      </Workspace>
    </div>
  );
}
