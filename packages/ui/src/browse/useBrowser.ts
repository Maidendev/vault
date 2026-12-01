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

/** Where the browser is, with back and forward like a web browser's. */
export function useBrowser() {
  const [history, setHistory] = useState<History>({ stack: [], index: -1 });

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
    back,
    forward,
    canBack: history.index > 0,
    canForward: history.index < history.stack.length - 1,
  };
}
