// A tiny React hook driver for the kit's hook tests (A6): the four hooks the kit uses (useState, useRef, useEffect,
// useSyncExternalStore) on plain memory, so a hook can be mounted, pressed, re-rendered and unmounted in node without a
// DOM or a test package (the plan names none). A test file swaps React for it:
//
//   vi.mock("react", async () => (await import("./hook-driver")).fakeReact);
//
// Rules kept from React: state is per slot in call order; a setter takes a value or an updater and re-renders; an
// effect runs after the render when its dependencies changed, and its cleanup runs before the next run and on unmount;
// `strict` runs each first effect, its cleanup and the effect again, as React's StrictMode does in development.

type Slot = { v: unknown };
type Effect = { deps: unknown[] | undefined; cleanup?: (() => void) | void };

interface Mounted {
  slots: Slot[];
  effects: Effect[];
  i: number;
  ei: number;
  pending: (() => void)[];
  render: () => void;
  unsubs: (() => void)[];
  alive: boolean;
  /** Calls to any state setter, counted before the unmounted check drops them. */
  sets: number;
}

let current: Mounted | null = null;

const same = (a: unknown[] | undefined, b: unknown[] | undefined) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

function slot<T>(init: () => T): Slot {
  const m = current!;
  const s = m.slots[m.i] ?? (m.slots[m.i] = { v: init() });
  m.i++;
  return s;
}

export const fakeReact = {
  useState<T>(init: T | (() => T)): [T, (v: T | ((o: T) => T)) => void] {
    const m = current!;
    const s = slot(() => (typeof init === "function" ? (init as () => T)() : init));
    const set = (v: T | ((o: T) => T)) => {
      m.sets++;
      if (!m.alive) return;
      s.v = typeof v === "function" ? (v as (o: T) => T)(s.v as T) : v;
      m.render();
    };
    return [s.v as T, set];
  },
  useRef<T>(init: T): { current: T } {
    return slot(() => ({ current: init })).v as { current: T };
  },
  useEffect(fn: () => (() => void) | void, deps?: unknown[]) {
    const m = current!;
    const k = m.ei++;
    const e = m.effects[k];
    if (e && same(e.deps, deps)) return;
    m.pending.push(() => {
      const old = m.effects[k];
      if (old?.cleanup) old.cleanup();
      m.effects[k] = { deps, cleanup: fn() };
    });
  },
  useSyncExternalStore<T>(subscribe: (fn: () => void) => () => void, get: () => T): T {
    const m = current!;
    slot(() => m.unsubs.push(subscribe(() => m.alive && m.render())));
    return get();
  },
};

/**
 * A mounted hook: `now` is what it returned at its last render; `sets` counts the calls to its state setters, those
 * after unmount included (which change nothing); unmount() runs its cleanups.
 */
export function mountHook<T>(hook: () => T, opts: { strict?: boolean } = {}): { readonly now: T; readonly renders: number; readonly sets: number; unmount: () => void } {
  let out: T;
  let renders = 0;
  let rendering = false;
  let again = false;
  const m: Mounted = {
    slots: [],
    effects: [],
    i: 0,
    ei: 0,
    pending: [],
    unsubs: [],
    alive: true,
    sets: 0,
    render: () => {
      if (rendering) {
        again = true;
        return;
      }
      do {
        again = false;
        rendering = true;
        const prev = current;
        current = m;
        m.i = 0;
        m.ei = 0;
        try {
          out = hook();
          renders++;
        } finally {
          current = prev;
          rendering = false;
        }
        const first = renders === 1;
        const run = m.pending.splice(0);
        for (const f of run) f();
        if (first && opts.strict) {
          // StrictMode: every effect's cleanup, then every effect again.
          for (const e of m.effects) e?.cleanup?.();
          m.effects = [];
          m.ei = 0;
          current = m;
          m.i = 0;
          try {
            out = hook();
          } finally {
            current = prev;
          }
          for (const f of m.pending.splice(0)) f();
        }
      } while (again);
    },
  };
  m.render();
  return {
    get now() {
      return out;
    },
    get renders() {
      return renders;
    },
    get sets() {
      return m.sets;
    },
    unmount: () => {
      for (const e of m.effects) e?.cleanup?.();
      for (const u of m.unsubs) u();
      m.alive = false;
    },
  };
}
