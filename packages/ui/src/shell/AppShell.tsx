import type { CSSProperties, ReactNode } from "react";
import { ResizeHandle, usePanelWidth, type PanelSize } from "./ResizeHandle";

interface AppShellProps {
  topBar: ReactNode;
  sidebar: ReactNode;
  inspector: ReactNode;
  /** The content area. */
  children: ReactNode;
}

const SIDEBAR: PanelSize = { storageKey: "vault.sidebarWidth", initial: 232, min: 180, max: 520 };
const INSPECTOR: PanelSize = {
  storageKey: "vault.inspectorWidth",
  initial: 340,
  min: 260,
  max: 760,
};

const panelWidth = (width: number) => ({ "--panel-w": `${width}px` }) as CSSProperties;

/**
 * The frame every screen sits in: top bar, locations on the left, content in
 * the middle, preview and details on the right. The two side panels start at
 * 232 px and 340 px and can be dragged wider or narrower by their inner edge;
 * the widths are remembered. Below 1024 px the three panels stack: sidebar,
 * content, inspector.
 */
export function AppShell({ topBar, sidebar, inspector, children }: AppShellProps) {
  const [sidebarWidth, setSidebarWidth] = usePanelWidth(SIDEBAR);
  const [inspectorWidth, setInspectorWidth] = usePanelWidth(INSPECTOR);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      {topBar}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <aside
          aria-label="Locations"
          style={panelWidth(sidebarWidth)}
          className="shrink-0 border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:w-[var(--panel-w)] lg:max-w-[40vw] lg:overflow-y-auto lg:border-b-0 lg:border-r"
        >
          {sidebar}
        </aside>
        <ResizeHandle
          label="Resize the locations panel"
          width={sidebarWidth}
          size={SIDEBAR}
          edge="right"
          onResize={setSidebarWidth}
        />
        <main className="flex min-h-[360px] min-w-0 flex-1 flex-col lg:min-h-0">{children}</main>
        <ResizeHandle
          label="Resize the details panel"
          width={inspectorWidth}
          size={INSPECTOR}
          edge="left"
          onResize={setInspectorWidth}
        />
        <aside
          aria-label="Preview and details"
          style={panelWidth(inspectorWidth)}
          className="shrink-0 border-t border-card-border bg-card text-card-foreground lg:w-[var(--panel-w)] lg:max-w-[40vw] lg:overflow-y-auto lg:border-l lg:border-t-0"
        >
          {inspector}
        </aside>
      </div>
    </div>
  );
}
