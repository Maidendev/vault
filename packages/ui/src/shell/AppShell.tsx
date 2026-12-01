import type { ReactNode } from "react";

interface AppShellProps {
  topBar: ReactNode;
  sidebar: ReactNode;
  inspector: ReactNode;
  /** The content area. */
  children: ReactNode;
}

/**
 * The frame every screen sits in: top bar, locations on the left (232 px),
 * content in the middle, preview and details on the right (340 px). Below
 * 1024 px the three panels stack: sidebar, content, inspector.
 */
export function AppShell({ topBar, sidebar, inspector, children }: AppShellProps) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {topBar}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <aside
          aria-label="Locations"
          className="shrink-0 border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:w-[232px] lg:overflow-y-auto lg:border-b-0 lg:border-r"
        >
          {sidebar}
        </aside>
        <main className="flex min-h-[360px] min-w-0 flex-1 flex-col lg:min-h-0">{children}</main>
        <aside
          aria-label="Preview and details"
          className="shrink-0 border-t border-card-border bg-card text-card-foreground lg:w-[340px] lg:overflow-y-auto lg:border-l lg:border-t-0"
        >
          {inspector}
        </aside>
      </div>
    </div>
  );
}
