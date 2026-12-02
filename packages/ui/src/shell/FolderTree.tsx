import { DEFAULT_LIST_OPTIONS, type Source } from "@maiden-vault/core";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Folder } from "lucide-react";
import { useEffect, useRef } from "react";
import { cx } from "../util";

// The folder tree under a drive or a favorite in the left column. Folders are
// read when a branch is opened, one level at a time, through the Source (the
// same call the Files area uses), and again when a drive or folder changes.

/** The first part of every tree query key, so the app can refresh all branches at once. */
export const TREE_QUERY = "tree";

/** The most subfolders one branch shows; a folder with more says so. */
const MAX_SHOWN = 500;
/** Subfolders are read a page at a time; this many pages is far more than anyone browses. */
const MAX_PAGES = 5;
const INDENT = 14;

/** Which branch a key belongs to: "v" under a drive, "f" under a favorite. */
export type TreeScope = "v" | "f";

export const treeKey = (scope: TreeScope, volumeId: string, path: string) =>
  `${scope}:${volumeId}:${path}`;

export interface TreeContext {
  source: Source;
  showHidden: boolean;
  /** Keys (see treeKey) of the branches that are open. */
  expanded: ReadonlySet<string>;
  onToggle: (key: string) => void;
  /** The folder on show, to mark it. */
  active: { volumeId: string; path: string } | null;
  onOpen: (volumeId: string, path: string) => void;
  /** Right-click on a folder. */
  onMenu: (volumeId: string, path: string, name: string, x: number, y: number) => void;
}

/** The folders (only) directly inside a folder, by name. */
function useSubfolders(ctx: TreeContext, volumeId: string, path: string, enabled: boolean) {
  const { source, showHidden } = ctx;
  return useQuery({
    queryKey: [TREE_QUERY, source.id, volumeId, path, showHidden],
    enabled,
    queryFn: async () => {
      const dir = { sourceId: source.id, volumeId, path };
      const names: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        // kinds: [] keeps folders only, so files in a big folder are never even looked at.
        const result = await source.list(dir, {
          ...DEFAULT_LIST_OPTIONS,
          limit: 1000,
          kinds: [],
          showHidden,
          cursor,
        });
        for (const entry of result.entries) if (entry.kind === "folder") names.push(entry.name);
        cursor = result.nextCursor;
        if (cursor === null) break;
      }
      return names;
    },
  });
}

interface CaretProps {
  open: boolean;
  /** Names the branch for screen readers. */
  label: string;
  onToggle: () => void;
}

/** The little arrow that opens and closes a branch. */
export function Caret({ open, label, onToggle }: CaretProps) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
      aria-expanded={open}
      onClick={onToggle}
      className="flex h-[26px] w-5 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <Icon size={14} aria-hidden="true" />
    </button>
  );
}

interface BranchProps {
  ctx: TreeContext;
  scope: TreeScope;
  volumeId: string;
  path: string;
  depth: number;
}

function Hint({ depth, children }: { depth: number; children: string }) {
  return (
    <li
      className="py-1 pr-2 text-xs text-muted-foreground"
      style={{ paddingLeft: 24 + depth * INDENT }}
    >
      {children}
    </li>
  );
}

/** What is inside a folder that is open: its subfolders, each of which can open in turn. */
export function Branch({ ctx, scope, volumeId, path, depth }: BranchProps) {
  const folders = useSubfolders(ctx, volumeId, path, true);
  if (folders.isPending) {
    return (
      <ul className="m-0 list-none p-0" role="status">
        <Hint depth={depth}>Reading…</Hint>
      </ul>
    );
  }
  if (folders.isError) {
    return (
      <ul className="m-0 list-none p-0">
        <Hint depth={depth}>Couldn't read this folder</Hint>
      </ul>
    );
  }
  const names = folders.data;
  const childPath = (name: string) => (path === "" ? name : `${path}/${name}`);
  // Past the cap, the folder that's open (or that leads to it) and any branch the person
  // opened still show, so a big folder never hides where they are.
  const keep = (name: string) => {
    const child = childPath(name);
    const active = ctx.active;
    return (
      ctx.expanded.has(treeKey(scope, volumeId, child)) ||
      (active?.volumeId === volumeId &&
        (active.path === child || active.path.startsWith(`${child}/`)))
    );
  };
  const shown = names.filter((name, i) => i < MAX_SHOWN || keep(name));
  return (
    <ul className="m-0 list-none p-0">
      {names.length === 0 && <Hint depth={depth}>No folders inside</Hint>}
      {shown.map((name) => (
        <FolderNode
          key={name}
          ctx={ctx}
          scope={scope}
          volumeId={volumeId}
          path={childPath(name)}
          name={name}
          depth={depth}
        />
      ))}
      {names.length > shown.length && (
        <Hint depth={depth}>
          {`…and ${(names.length - shown.length).toLocaleString("en-US")} more. Open the folder to see them.`}
        </Hint>
      )}
    </ul>
  );
}

interface NodeProps extends BranchProps {
  name: string;
}

function FolderNode({ ctx, scope, volumeId, path, name, depth }: NodeProps) {
  const key = treeKey(scope, volumeId, path);
  const open = ctx.expanded.has(key);
  const active = ctx.active?.volumeId === volumeId && ctx.active.path === path;
  // The open folder scrolls into view in the left column, however deep or long the tree is.
  // Not while a right-click menu is open: a scroll closes it, and the tree can finish
  // loading at any moment.
  const label = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active && !document.querySelector('[role="menu"]')) {
      label.current?.scrollIntoView({ block: "nearest" });
    }
  }, [active]);
  return (
    <li>
      <div className="flex items-center gap-0.5 pr-1" style={{ paddingLeft: 2 + depth * INDENT }}>
        <Caret open={open} label={name} onToggle={() => ctx.onToggle(key)} />
        <button
          ref={label}
          type="button"
          onClick={() => ctx.onOpen(volumeId, path)}
          onContextMenu={(event) => {
            event.preventDefault();
            ctx.onMenu(volumeId, path, name, event.clientX, event.clientY);
          }}
          title={path}
          data-tree-path={path}
          aria-current={active ? "true" : undefined}
          className={cx(
            "flex min-w-0 flex-1 items-center gap-2 rounded-control px-1.5 py-1 text-left",
            active ? "bg-selected text-selected-foreground" : "hover:bg-accent",
          )}
        >
          <Folder
            size={14}
            className={cx("shrink-0", !active && "text-muted-foreground")}
            aria-hidden="true"
          />
          <span className="min-w-0 truncate">{name}</span>
        </button>
      </div>
      {open && <Branch ctx={ctx} scope={scope} volumeId={volumeId} path={path} depth={depth + 1} />}
    </li>
  );
}
