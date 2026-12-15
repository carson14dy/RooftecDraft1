// A60b: the storm reads of Maps and Canvass are read again when the current area changes. The hooks run on a tiny stand-in for React's hooks
// (no DOM here): state, refs, effects with their dependency lists and cleanups, and useSyncExternalStore over the real area store.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  type Slot = { v?: unknown; deps?: unknown[]; cleanup?: (() => void) | void; unsub?: () => void };
  const st = { slots: [] as Slot[], i: 0, fn: null as null | (() => unknown), out: undefined as unknown, queued: false, pending: [] as Array<() => void> };
  const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const slot = (): Slot => (st.slots[st.i] ??= {});
  const render = () => {
    st.i = 0;
    st.pending = [];
    st.out = st.fn!();
    const run = st.pending;
    st.pending = [];
    run.forEach((f) => f());
  };
  const rerender = () => { if (!st.queued) { st.queued = true; queueMicrotask(() => { st.queued = false; render(); }); } };
  return { st, render, rerender, same, slot };
});

vi.mock("react", () => ({
  useState: (init: unknown) => {
    const s = h.slot();
    if (!("v" in s)) s.v = typeof init === "function" ? (init as () => unknown)() : init;
    const me = s;
    h.st.i++;
    return [me.v, (n: unknown) => { const next = typeof n === "function" ? (n as (x: unknown) => unknown)(me.v) : n; if (!Object.is(next, me.v)) { me.v = next; h.rerender(); } }];
  },
  useRef: (init: unknown) => { const s = h.slot(); s.v ??= { current: init }; h.st.i++; return s.v; },
  useCallback: (f: unknown) => { const s = h.slot(); s.v ??= f; h.st.i++; return s.v; },
  useEffect: (f: () => (() => void) | void, deps: unknown[]) => {
    const s = h.slot();
    h.st.i++;
    if (h.same(s.deps, deps)) return;
    s.deps = deps;
    h.st.pending.push(() => { s.cleanup?.(); s.cleanup = f(); });
  },
  useSyncExternalStore: (sub: (l: () => void) => () => void, get: () => unknown) => {
    const s = h.slot();
    h.st.i++;
    if (!s.unsub) s.unsub = sub(() => h.rerender());
    return get();
  },
}));

import { resetAreas, chooseCurrentArea, type AreaItem } from "../../app/shell/current-area";
import { useCanvassData } from "../../app/pages/canvass/client";
import { useMapsData } from "../../app/pages/maps/client";

const area = (id: string, isDefault: boolean): AreaItem => ({ id, name: `${id}, MT`, state: "MT", centre: { lon: -114, lat: 46.9 }, zoom: 11, isDefault });
const urls: string[] = [];
const flush = async () => { for (let k = 0; k < 6; k++) await new Promise((r) => setTimeout(r, 0)); };
const mount = (fn: () => unknown) => { h.st.slots = []; h.st.fn = fn; h.st.queued = false; h.render(); };
const body = (url: string): unknown => (url.startsWith("/api/storms/days") ? { from: "a", to: "b", days: [] } : {});
const storm = () => urls.filter((u) => /storms|storm-walk|maps\/watched/.test(u));

beforeEach(() => {
  resetAreas();
  urls.length = 0;
  vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => {} } });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    if (url === "/api/areas") return new Response(JSON.stringify({ areas: [area("m", true), area("s", false)] }), { status: 200 });
    return new Response(JSON.stringify(body(url)), { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const sel = { stormDay: "2026-07-10", buildingId: null, period: "30 days" };

describe("A60b storm reads follow the current area", () => {
  it("Maps: no area asked for first, then again with ?area= once /api/areas answers, and again when another is chosen", async () => {
    mount(() => useMapsData(sel));
    await flush();
    const first = storm().filter((u) => !u.includes("area="));
    expect(first.length).toBeGreaterThan(0);
    const withM = storm().filter((u) => u.includes("area=m"));
    expect(withM.some((u) => u.startsWith("/api/storms/days"))).toBe(true);
    expect(withM.some((u) => u.startsWith("/api/storms/sources"))).toBe(true);
    expect(withM.some((u) => u.startsWith("/api/storms/reports"))).toBe(true);
    expect(withM.some((u) => u.startsWith("/api/maps/watched"))).toBe(true);
    urls.length = 0;
    chooseCurrentArea("s");
    await flush();
    const withS = storm().filter((u) => u.includes("area=s"));
    expect(withS.some((u) => u.startsWith("/api/storms/days"))).toBe(true);
    expect(withS.some((u) => u.startsWith("/api/storms/reports"))).toBe(true);
    expect(storm().some((u) => u.includes("area=m"))).toBe(false);
  });

  it("Maps: with no areas the requests are as before, with no area parameter and no repeat", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { urls.push(url); return url === "/api/areas" ? new Response("<html>", { status: 200 }) : new Response(JSON.stringify(body(url)), { status: 200 }); }));
    mount(() => useMapsData(sel));
    await flush();
    expect(storm().some((u) => u.includes("area="))).toBe(false);
    const days = storm().filter((u) => u.startsWith("/api/storms/days"));
    expect(days).toHaveLength(1);
  });

  it("Canvass: the day picker reads again with the area, and an open walk list is read again for the new area", async () => {
    let out!: ReturnType<typeof useCanvassData>;
    mount(() => (out = useCanvassData({ source: null, filters: new Set(), buildingId: null, canManage: false, dotsBox: null })));
    await flush();
    expect(storm().some((u) => u.startsWith("/api/storms/days") && u.includes("area=m"))).toBe(true);
    expect(storm().some((u) => u.startsWith("/api/canvass/storm-walk-list"))).toBe(false);
    out.writes.loadWalkList("2026-07-10");
    await flush();
    urls.length = 0;
    chooseCurrentArea("s");
    await flush();
    expect(storm().some((u) => u.startsWith("/api/storms/days") && u.includes("area=s"))).toBe(true);
    expect(storm().some((u) => u.startsWith("/api/canvass/storm-walk-list") && u.includes("day=2026-07-10") && u.includes("area=s"))).toBe(true);
  });

  it("Canvass: an older area's walk-list answer that comes after a newer one's is ignored, and the old list is not shown while the new one loads", async () => {
    const held = new Map<string, (r: Response) => void>();
    const answer = (area: string, rows: string) => held.get(area)!(new Response(JSON.stringify({ marker: rows }), { status: 200 }));
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url === "/api/areas") return new Response(JSON.stringify({ areas: [area("m", true), area("s", false)] }), { status: 200 });
      if (url.startsWith("/api/canvass/storm-walk-list")) return new Promise<Response>((res) => held.set(/area=(\w+)/.exec(url)![1]!, res));
      return new Response(JSON.stringify(body(url)), { status: 200 });
    }));
    let out!: ReturnType<typeof useCanvassData>;
    mount(() => (out = useCanvassData({ source: null, filters: new Set(), buildingId: null, canManage: false, dotsBox: null })));
    await flush();
    out.writes.loadWalkList("2026-07-10");
    await flush();
    expect(held.has("m")).toBe(true);
    chooseCurrentArea("s");
    await flush();
    expect(held.has("s")).toBe(true);
    // The old area's list is still unanswered, and the page shows "loading" rather than any list.
    expect(out.data.walkList.status).toBe("loading");
    answer("s", "new area");
    await flush();
    expect(out.data.walkList).toEqual({ status: "ok", data: { marker: "new area" } });
    answer("m", "old area");
    await flush();
    expect(out.data.walkList).toEqual({ status: "ok", data: { marker: "new area" } });
  });
});
