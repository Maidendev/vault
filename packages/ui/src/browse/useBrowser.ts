import { useCallback, useState } from "react";

/** A folder on show: a volume and a path inside it ("" = the volume's top folder). */
export interface BrowserLocation {
  volumeId: string;
  path: string;
}

interface History {
  stack: BrowserLocation[];
  index: number;
}

const same = (a: BrowserLocation | undefined, b: BrowserLocation) =>
  a !== undefined && a.volumeId === b.volumeId && a.path === b.path;

/** A saved location read back from storage, or null if it isn't one. */
export function parseLocation(raw: unknown): BrowserLocation | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { volumeId, path } = raw as Record<string, unknown>;
  return typeof volumeId === "string" && volumeId !== "" && typeof path === "string"
    ? { volumeId, path }
    : null;
}

/**
 * Where the browser is, with back and forward like a web browser's. `initial` is
 * where it starts (the last folder from the previous run); it is read once.
 */
export function useBrowser(initial: BrowserLocation | null = null) {
  const [history, setHistory] = useState<History>(() =>
    initial ? { stack: [initial], index: 0 } : { stack: [], index: -1 },
  );

  /** Start over at `to` (or nowhere) with no back or forward: for a place that turned out to be gone. */
  const reset = useCallback((to: BrowserLocation | null) => {
    setHistory(to ? { stack: [to], index: 0 } : { stack: [], index: -1 });
  }, []);

  const navigate = useCallback((to: BrowserLocation) => {
    setHistory((h) => {
      if (same(h.stack[h.index], to)) return h;
      const stack = [...h.stack.slice(0, h.index + 1), to];
      return { stack, index: stack.length - 1 };
    });
  }, []);

  const back = useCallback(() => {
    setHistory((h) => (h.index > 0 ? { ...h, index: h.index - 1 } : h));
  }, []);

  const forward = useCallback(() => {
    setHistory((h) => (h.index < h.stack.length - 1 ? { ...h, index: h.index + 1 } : h));
  }, []);

  const location: BrowserLocation | null = history.stack[history.index] ?? null;

  return {
    location,
    navigate,
    reset,
    back,
    forward,
    canBack: history.index > 0,
    canForward: history.index < history.stack.length - 1,
  };
}
