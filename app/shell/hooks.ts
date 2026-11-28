// The office frame's own state (A4): the sidebar, the phone width and the connection. Each is read with
// useSyncExternalStore, so a server render and its first browser render agree (the sidebar open, the wide screen,
// online) and the browser then shows the stored or measured state; a browser render without a server render (the
// test build) shows it from the first frame.
import { useCallback, useState, useSyncExternalStore } from "react";

/** The browser key the sidebar's state is stored under: the shell template's own key, so both remember the same choice. */
export const SIDE_KEY = "rooftec.side";

const sideListeners = new Set<() => void>();
/** The choice when the browser keeps no storage (a private window): it lasts while the page is open. */
let unstored: boolean | null = null;
function readSide(): boolean {
  if (unstored !== null) return unstored;
  try {
    return window.localStorage.getItem(SIDE_KEY) !== "closed";
  } catch {
    return true;
  }
}
function subscribeSide(fn: () => void): () => void {
  sideListeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SIDE_KEY) fn();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    sideListeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

/** The sidebar: open unless the viewer collapsed it in this browser. A toggle is remembered and marked touched. */
export function useSidebar(): { open: boolean; touched: boolean; toggle: () => void } {
  const open = useSyncExternalStore(subscribeSide, readSide, () => true);
  const [touched, setTouched] = useState(false);
  const toggle = useCallback(() => {
    const next = !readSide();
    try {
      window.localStorage.setItem(SIDE_KEY, next ? "open" : "closed");
    } catch {
      unstored = next;
    }
    setTouched(true);
    for (const fn of sideListeners) fn();
  }, []);
  return { open, touched, toggle };
}

function media(query: string): [(fn: () => void) => () => void, () => boolean] {
  return [
    (fn) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", fn);
      return () => m.removeEventListener("change", fn);
    },
    () => window.matchMedia(query).matches,
  ];
}
const [subscribeNarrow, readNarrow] = media("(max-width: 600px)");

/** A phone's width: the shell template's own test (600 px or less). */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, readNarrow, () => false);
}

function subscribeOnline(fn: () => void): () => void {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
}

/** The browser's connection: the header shows the design's Offline pill while it is lost. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** The current tab or the logo on its own page: back to the top, and the page's heading takes focus (the design's S1, S10). */
export function toTop(e: { preventDefault(): void }): void {
  e.preventDefault();
  try {
    window.scrollTo({ top: 0, behavior: "auto" });
  } catch {
    // no scrolling in this environment
  }
  setTimeout(() => {
    const h = document.querySelector<HTMLElement>("main h1");
    if (!h) return;
    if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }, 0);
}
