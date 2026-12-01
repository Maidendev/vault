import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

// Small preferences kept in this computer's browser storage: the panel layout,
// the thumbnail size. Everything read back is parsed, because storage can hold
// anything (an older version's shape, a hand edit, nothing at all).

function read<T>(key: string, parse: (raw: unknown) => T, fallback: () => T): T {
  try {
    const text = window.localStorage.getItem(key);
    return text === null ? fallback() : parse(JSON.parse(text) as unknown);
  } catch {
    return fallback();
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is unavailable; the setting still applies until the window closes.
  }
}

export const parseBool = (raw: unknown): boolean => raw === true;

/**
 * State that survives restarts. Saved shortly after the last change, so
 * dragging a divider (dozens of changes a second) writes once, and flushed
 * when the window closes.
 */
export function usePersisted<T>(
  key: string,
  parse: (raw: unknown) => T,
  fallback: () => T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => read(key, parse, fallback));
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    const timer = window.setTimeout(() => write(key, value), 200);
    return () => window.clearTimeout(timer);
  }, [key, value]);

  useEffect(() => {
    const flush = () => write(key, latest.current);
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [key]);

  return [value, setValue];
}
