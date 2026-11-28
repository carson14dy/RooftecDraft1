// The popup manager's state (A5; plan 1.1, "Popups"): which popup is open, where it was opened from, whether the
// "Discard what you typed?" question is up, where a rail mini popup was dragged, and the toast. One popup at a time,
// as the shell template has it.
//
// The manager (./manager.ts) reads and writes this through a store. The office layout keeps it in a small store of its
// own (localStore below). The sample test build keeps it in the design logic's own state (app/sample/office.tsx),
// because the design's data code, which stays until A13 to A23, reads and writes the same fields.
import { useSyncExternalStore } from "react";

/** Where a popup was opened from: the trigger's box, in page pixels (the design's shAnch), and its fitted place. */
export interface Anchor {
  left: number;
  right: number;
  /** Below the trigger, 6 px clear. */
  top: number;
  /** The trigger's top. */
  ttop: number;
  /** The trigger's middle, in window pixels (the rail mini popup's nub). */
  mid: number;
  /** The trigger's left, in window pixels. */
  rl: number;
  /** An anchored popover's fitted place (shAnchFit), once measured. */
  fitT?: number;
  fitL?: number;
}

/** A toast (K13): its text, whether it offers Undo, how long it stays, an optional link. */
export interface Toast {
  text: string;
  undo: boolean;
  ms: number;
  /** A new toast is a new object with a new id: the manager places it again. */
  id: number;
  link: { href: string; label: string } | null;
}

export interface PopState {
  /** The open popup's id (P-01 to P-14, CONN, a sheet such as P-03a, a kit popup), or null. */
  open: string | null;
  anch: Anchor | null;
  /** "Discard what you typed?" is up over the open sheet. */
  ask: boolean;
  /** The open sheet holds typing that Close would lose. */
  dirty: boolean;
  /** The profile menu's View as list is expanded. */
  va: boolean;
  /** A rail mini popup dragged free of the rail: its top-left corner in window pixels; null while docked. */
  toolPos: { x: number; y: number } | null;
  toast: Toast | null;
}

export const CLOSED_STATE: PopState = { open: null, anch: null, ask: false, dirty: false, va: false, toolPos: null, toast: null };

/**
 * Where the state lives. `set` merges the patch at once (a read right after it sees the change), asks for a render,
 * and calls `done` after that render is on screen. `extra` is merged beside it: what an open passes for the popup's
 * own fields (the design's names in the sample build; the office layout keeps them in `extra`).
 */
export interface PopStore {
  get(): PopState;
  set(patch: Partial<PopState>, extra?: Record<string, unknown> | null, done?: () => void): void;
}

/** The office layout's own store, with the fields an open passed (none are read before A13). */
export interface LocalStore extends PopStore {
  subscribe(fn: () => void): () => void;
  extra(): Record<string, unknown>;
  /** Runs the `done` callbacks of the renders now on screen (the hook calls it after each commit). */
  flush(): void;
}

export function localStore(): LocalStore {
  let state = CLOSED_STATE;
  let ext: Record<string, unknown> = {};
  const listeners = new Set<() => void>();
  let pending: (() => void)[] = [];
  return {
    get: () => state,
    extra: () => ext,
    set(patch, extra, done) {
      state = { ...state, ...patch };
      if (extra) ext = { ...ext, ...extra };
      if (done) pending.push(done);
      for (const fn of listeners) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    flush() {
      const run = pending;
      pending = [];
      for (const fn of run) fn();
    },
  };
}

/** Renders with the local store's state. */
export function useLocalState(store: LocalStore): PopState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
