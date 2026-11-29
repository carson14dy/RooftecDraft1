// K2, the panel states (A6): a list or card is ready, or shows one of the five states the design draws for it: first
// use (nothing yet), loading, unavailable ("That is not the same as none"), offline (saved copies, as of a time) and the
// permission panel (K15). Ported from the shell template's kit (shPanel and its Retry) as behaviour only, on the old
// state panel's kinds and live-region rule (app/components/StatePanel.tsx: STATE_KINDS, stateLive), so the old screens
// and the kit name the same five states the same way. What each panel says is the page's own (its markup).
//
// Unknown is not zero (invariant 6): while a list is loading or unavailable its count is unknown, never 0 (count()).
import { useEffect, useRef, useState } from "react";

import { STATE_KINDS, stateLive, type StateKind } from "../components/StatePanel";
import { OnceGate } from "./OncePerTap";

export { STATE_KINDS };

/** The design's panel-state tweak (and what a page's read returns): the list is ready, empty, loading or unavailable. */
export type PanelTweak = "ready" | "first use" | "loading" | "unavailable";

export interface Panel {
  ready: boolean;
  first: boolean;
  loading: boolean;
  unavailable: boolean;
  /** Offline is shown beside the others (saved copies, "As of …"), not instead of them. */
  offline: boolean;
  /** The old state panel's kind for the state on screen; null when the list is ready. */
  kind: StateKind | null;
  /** The panel's live region: loading is a busy status, unavailable an alert (the design's role="alert"). */
  role: "status" | "alert" | undefined;
  busy: boolean;
}

/** How long the sample's Retry shows the loading state before the list is read again (the design's 900 ms). */
export const RETRY_MS = 900;

/** The panel for a state (`retrying` wins over the page's own while a Retry runs). */
export function panelOf(state: PanelTweak, offline: boolean, retrying?: PanelTweak | null): Panel {
  const s = retrying || state;
  const kind: StateKind | null = s === "first use" ? "first-use" : s === "loading" ? "loading" : s === "unavailable" ? "unavailable" : null;
  const live = kind ? stateLive(kind) : {};
  return {
    ready: s === "ready",
    first: s === "first use",
    loading: s === "loading",
    unavailable: s === "unavailable",
    offline,
    kind,
    role: live.role ?? (kind === "unavailable" ? "alert" : undefined),
    busy: !!live.busy,
  };
}

/** A list's count as a panel may print it: a number only when the list is ready; otherwise unknown, never 0. */
export function count(p: Pick<Panel, "ready">, n: number | null | undefined): number | "unknown" {
  return p.ready && typeof n === "number" && Number.isFinite(n) ? n : "unknown";
}

/**
 * The sample build's Retry (app/sample/kit.ts): the panel shows loading at once, and after RETRY_MS (the design's stand-in
 * for the read) the retrying state ends (`set(null)`) and `done` runs. A second press while it runs does nothing. The
 * end is always null: what the panel shows next is the page's own state, never "ready" on Retry's say (a list still
 * unavailable stays unavailable, its count unknown). The sample, whose design has no data to read, maps null to ready.
 */
export class PanelRetry {
  private timer: ReturnType<typeof setTimeout> | undefined;
  running = false;
  constructor(private readonly set: (s: PanelTweak | null) => void) {}
  retry(done?: () => void): void {
    if (this.running) return;
    this.running = true;
    this.set("loading");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.running = false;
      this.set(null);
      done?.();
    }, RETRY_MS);
  }
  stop(): void {
    clearTimeout(this.timer);
    this.running = false;
  }
}

/**
 * The panel of a list the page reads: its state, the connection, and Retry. Retry shows loading and calls `reload`
 * (the page's read, required) once; loading holds until what it returns has settled, with no fixed wait, and a second
 * press meanwhile does nothing. Then the panel is the page's `state` again: a read that still fails leaves it
 * unavailable, and its count unknown.
 */
export function usePanel(state: PanelTweak, offline: boolean, reload: () => unknown): Panel & { retry: () => void } {
  const [retrying, setRetrying] = useState<PanelTweak | null>(null);
  const gate = useRef<OnceGate | null>(null);
  gate.current ??= new OnceGate((busy) => setRetrying(busy ? "loading" : null));
  useEffect(() => {
    const g = gate.current!;
    g.alive = true;
    return () => {
      g.alive = false;
    };
  }, []);
  return { ...panelOf(state, offline, retrying), retry: () => void gate.current!.press(reload) };
}
