import { ChevronRight } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { cx } from "../util";

export interface MenuItem {
  label: string;
  /** What choosing it does. Items with `children` open a submenu instead. */
  onSelect?: () => void;
  /** A submenu: opens on hover, click, or the right arrow key. */
  children?: MenuItem[];
  disabled?: boolean;
  /** A line between groups of items (the label is ignored). */
  separator?: boolean;
}

/** A right-click menu: where it was asked for, and what it offers. */
export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
}

interface ContextMenuProps {
  menu: MenuState;
  onClose: () => void;
}

const EDGE = 8;
const ITEM =
  "flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50 disabled:hover:bg-transparent";
const PANEL =
  "min-w-[200px] max-w-[340px] rounded-button border border-popover-border bg-popover p-1 text-popover-foreground shadow-xl shadow-black/50";

/** The items of one panel that can take the keyboard (not separators, not disabled). */
function focusable(panel: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(
    panel?.querySelectorAll<HTMLButtonElement>(':scope > div > [role="menuitem"]:not(:disabled)') ??
      [],
  );
}

interface PanelProps {
  items: MenuItem[];
  onClose: () => void;
  /** Present on submenus: close this one and go back to its parent. */
  onBack?: () => void;
  focusFirst?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** One level of a menu. Submenus are panels inside panels, so a click anywhere in them counts as "inside". */
function MenuPanel({ items, onClose, onBack, focusFirst, className, style }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ index: number; byKey: boolean } | null>(null);

  useLayoutEffect(() => {
    if (focusFirst) focusable(ref.current)[0]?.focus();
  }, [focusFirst]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation(); // only the innermost panel answers
    const buttons = focusable(ref.current);
    const at = buttons.findIndex((b) => b === document.activeElement);
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        if (buttons.length === 0) return;
        const step = event.key === "ArrowDown" ? 1 : -1;
        buttons[(at + step + buttons.length) % buttons.length]?.focus();
        return;
      }
      case "ArrowRight": {
        const index = Number(document.activeElement?.getAttribute("data-index"));
        if (items[index]?.children) {
          event.preventDefault();
          setOpen({ index, byKey: true });
        }
        return;
      }
      case "ArrowLeft":
        if (onBack) {
          event.preventDefault();
          onBack();
        }
        return;
      case "Escape":
        event.preventDefault();
        if (onBack) onBack();
        else onClose();
        return;
      case "Tab":
        event.preventDefault();
        onClose();
        return;
    }
  };

  return (
    <div ref={ref} role="menu" onKeyDown={onKeyDown} className={className} style={style}>
      {items.map((item, index) => {
        if (item.separator) {
          return <div key={index} role="separator" className="my-1 h-px bg-popover-border" />;
        }
        const children = item.children;
        const isOpen = children !== undefined && open?.index === index;
        return (
          <div
            key={`${index}:${item.label}`}
            className="relative"
            onMouseEnter={() => {
              if (!item.disabled) setOpen(children ? { index, byKey: false } : null);
            }}
          >
            <button
              type="button"
              role="menuitem"
              data-index={index}
              disabled={item.disabled}
              aria-haspopup={children ? "menu" : undefined}
              aria-expanded={children ? isOpen : undefined}
              onClick={() => {
                if (children) {
                  setOpen({ index, byKey: false });
                  return;
                }
                onClose();
                item.onSelect?.();
              }}
              className={cx(ITEM, isOpen && "bg-accent")}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {children && (
                <ChevronRight
                  size={14}
                  aria-hidden="true"
                  className="shrink-0 text-muted-foreground"
                />
              )}
            </button>
            {children && isOpen && (
              <SubMenu
                items={children}
                onClose={onClose}
                focusFirst={open?.byKey ?? false}
                onBack={() => {
                  setOpen(null);
                  ref.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus();
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A submenu beside its parent item; it opens to the left or shifts up instead of leaving the window. */
function SubMenu({ items, onClose, onBack, focusFirst }: PanelProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ left: "100%", top: -5 });

  useLayoutEffect(() => {
    const box = holder.current?.getBoundingClientRect();
    if (!box) return;
    const next: CSSProperties = {};
    if (box.right > window.innerWidth - EDGE) next.right = "100%";
    else next.left = "100%";
    const overflow = box.bottom - (window.innerHeight - EDGE);
    next.top = overflow > 0 ? -5 - overflow : -5;
    setStyle(next);
  }, [items.length]);

  return (
    <div ref={holder} className="absolute z-10" style={style}>
      <MenuPanel
        items={items}
        onClose={onClose}
        onBack={onBack}
        focusFirst={focusFirst}
        className={PANEL}
      />
    </div>
  );
}

/**
 * The right-click menu. Opens at the pointer, stays inside the window, and
 * closes on a choice, Escape, a click elsewhere, a scroll or the window
 * losing focus. Arrow keys move through it; the right arrow opens a submenu
 * and the left arrow or Escape closes it.
 */
export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: menu.x, top: menu.y });

  // Keep the whole menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPosition({
      left: Math.max(EDGE, Math.min(menu.x, window.innerWidth - width - EDGE)),
      top: Math.max(EDGE, Math.min(menu.y, window.innerHeight - height - EDGE)),
    });
  }, [menu]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) {
        onClose();
      }
    };
    // The folder tree in the left column changes height as folders load, which can scroll it
    // without the person doing anything. That must not dismiss a menu they just opened.
    const scrolled = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-panel="locations"]')) {
        return;
      }
      onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      style={position}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-50"
    >
      <MenuPanel items={menu.items} onClose={onClose} focusFirst className={PANEL} />
    </div>
  );
}
