// K5, one create per tap (A6): a create or save button goes busy at once, a second press while it is busy does
// nothing, and the action runs once. Ported from the shell template's kit (kitRun, and the busy reset when a sheet
// closes in kitUpdate) as behaviour only. The server's idempotency keys (packages/domain) make a repeated request
// harmless; this keeps the second press from being sent at all.
import { useEffect, useRef, useState } from "react";

/** How long the sample's button shows busy before the action runs (the design's 450 ms stand-in for the server). */
export const BUSY_MS = 450;

/** Where the busy flag lives: the screen's state (the sample build: the design logic's kitBusy). */
export interface BusyStore {
  get(): boolean;
  set(busy: boolean): void;
}

/**
 * The sample build's press (app/sample/kit.ts): the design's kitRun, busy for a fixed `ms` and then the action, with the
 * sheet's close calling it off. A real screen uses OnceGate (below), which waits on the request itself.
 */
export class OncePerTap {
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly store: BusyStore) {}

  /** Runs `fn` once after `ms`; a press while busy does nothing. A sheet that closes meanwhile (cancel) runs nothing. */
  run(fn: () => void, ms?: number): boolean {
    if (this.busy || this.store.get()) return false;
    this.busy = true;
    this.store.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.busy = false;
      if (!this.store.get()) return;
      this.store.set(false);
      fn();
    }, ms || BUSY_MS);
    return true;
  }

  /** The sheet closed: the press is called off and the button is idle again. */
  cancel(): void {
    clearTimeout(this.timer);
    this.busy = false;
    if (this.store.get()) this.store.set(false);
  }

  /** The screen cleared its own busy flag (a sheet closed): the timer stops and the next press is taken again. */
  reset(): void {
    clearTimeout(this.timer);
    this.busy = false;
  }

  get isBusy(): boolean {
    return this.busy || this.store.get();
  }
}

/**
 * One create per tap on real data: the press goes busy at once and runs the action at once; busy holds until what the
 * action returns has settled (a promise: the request), so a second press while the request is out does nothing. There
 * is no fixed wait: the sample's 450 ms (BUSY_MS, the class above) is the design's stand-in for the server and stays in
 * the sample build only. A failed action ends busy too, so the person may try again.
 */
export class OnceGate {
  private pending = false;
  /** False once the screen is gone: a request that settles afterwards writes nothing. */
  alive = true;
  constructor(private readonly set: (busy: boolean) => void) {}

  /** Runs `fn` now unless a press is still out; returns whether it ran. */
  press(fn: () => unknown): boolean {
    if (this.pending) return false;
    this.pending = true;
    if (this.alive) this.set(true);
    const end = () => {
      this.pending = false;
      if (this.alive) this.set(false);
    };
    let out: unknown;
    try {
      out = fn();
    } catch (e) {
      end();
      throw e;
    }
    void Promise.resolve(out).then(end, end);
    return true;
  }

  get isBusy(): boolean {
    return this.pending;
  }
}

/**
 * A create button's press for a React screen: `[busy, press]`. press(fn) runs fn at once and holds busy until the
 * promise fn returns has settled; a second press meanwhile does nothing and returns false.
 */
export function useOncePerTap(): [boolean, (fn: () => unknown) => boolean] {
  const [busy, setBusy] = useState(false);
  const gate = useRef<OnceGate | null>(null);
  gate.current ??= new OnceGate(setBusy);
  useEffect(() => {
    const g = gate.current!;
    g.alive = true;
    return () => {
      g.alive = false;
    };
  }, []);
  return [busy, (fn) => gate.current!.press(fn)];
}
