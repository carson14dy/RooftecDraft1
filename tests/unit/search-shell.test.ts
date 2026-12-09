import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import { LIVE_LOCAL, liveValues, officeBag } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { searchKey, searchValues } from "../../app/shell/popups/search";
import { localStore } from "../../app/shell/popups/state";
import { boldParts, kindsOn, makeSearchLoop, searchGroups, searchPath, type SearchState } from "../../app/shell/search";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";

// A20b: the shell's search reads GET /api/search, waits ~200 ms, drops stale answers, maps the filter to in=, shows no empty group
// and no sample row. The call is a fake; synthetic rows only, no money.

const answer = {
  groups: [
    { key: "jobs", rows: [{ id: "j1", title: "P-1045 · 12 Lindenwood Dr", subtitle: "Quote", href: "/projects/j1" }] },
    { key: "customers", rows: [] },
    { key: "addresses", rows: [{ id: "a1", title: "12 Lindenwood Dr", subtitle: "P-1045", href: "/projects/j1" }] },
    { key: "messages", rows: [] },
    { key: "mystery", rows: [{ id: "x", title: "x", subtitle: "", href: "/x" }] },
  ],
};

describe("search groups", () => {
  it("keeps the answer's order, words the groups, drops empty and unknown ones, bolds the match", () => {
    const g = searchGroups(answer, "lind");
    expect(g.map((x) => x.label)).toEqual(["Jobs", "Addresses"]);
    expect(g[0]!.rows[0]).toMatchObject({ title: "P-1045 · 12 Lindenwood Dr", meta: "Quote", href: "/projects/j1", icon: "shg-index" });
    expect(g[0]!.rows[0]!.parts).toEqual([{ t: "P-1045 · 12 ", p: true }, { t: "Lind", b: true }, { t: "enwood Dr", p: true }]);
    expect(boldParts("abc", "zz")).toEqual([{ t: "abc", p: true }]);
    expect(searchGroups({ groups: undefined } as never, "ab")).toEqual([]);
  });

  it("maps the filter to in=, and leaves it out when every place is on", () => {
    expect(searchPath("lind", kindsOn({}))).toBe("/api/search?q=lind");
    expect(searchPath("p 1", kindsOn({ Messages: false, Notes: false }))).toBe("/api/search?q=p%201&in=jobs,customers,addresses,documents");
  });
});

describe("search loop", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (call: (p: string, s: AbortSignal) => Promise<unknown>) => {
    const states: SearchState[] = [];
    const loop = makeSearchLoop({ call, onState: (s) => states.push(s) });
    return { states, loop, last: () => states[states.length - 1]! };
  };

  it("waits 200 ms after the last key and reads once", async () => {
    const call = vi.fn((_p: string, _s: AbortSignal) => Promise.resolve<unknown>(answer));
    const { loop, last } = setup(call);
    loop.ask("li", ["Jobs"]);
    vi.advanceTimersByTime(150);
    loop.ask("lin", ["Jobs"]);
    vi.advanceTimersByTime(199);
    expect(call).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0]![0]).toBe("/api/search?q=lin&in=jobs");
    await vi.runAllTimersAsync();
    expect(last()).toMatchObject({ q: "lin", done: true });
    expect(last().groups.map((g) => g.label)).toEqual(["Jobs", "Addresses"]);
  });

  it("cancels a stale read and drops its answer", async () => {
    const signals: AbortSignal[] = [];
    const resolvers: ((v: unknown) => void)[] = [];
    const { loop, last } = setup((_p, s) => (signals.push(s), new Promise((r) => resolvers.push(r))));
    loop.ask("lin", []);
    expect(last()).toMatchObject({ q: "lin", done: true, groups: [] });
    loop.ask("lin", ["Jobs"]);
    vi.advanceTimersByTime(200);
    loop.ask("lind", ["Jobs"]);
    expect(signals[0]!.aborted).toBe(true);
    vi.advanceTimersByTime(200);
    resolvers[0]!(answer);
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ q: "lind", done: false });
    resolvers[1]!({ groups: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ q: "lind", done: true, groups: [] });
  });

  it("keeps the last groups on screen while the next read is in flight, and clears them on a short query or a failed read", async () => {
    const resolvers: ((v: unknown) => void)[] = [];
    const { loop, last } = setup(() => new Promise((r) => resolvers.push(r)));
    loop.ask("lin", ["Jobs"]);
    expect(last()).toMatchObject({ q: "lin", done: false, groups: [] });
    vi.advanceTimersByTime(200);
    resolvers[0]!(answer);
    await vi.advanceTimersByTimeAsync(0);
    expect(last().groups.map((g) => g.label)).toEqual(["Jobs", "Addresses"]);
    loop.ask("lind", ["Jobs"]);
    expect(last()).toMatchObject({ q: "lind", done: false });
    expect(last().groups.map((g) => g.label)).toEqual(["Jobs", "Addresses"]);
    vi.advanceTimersByTime(200);
    resolvers[1]!({ groups: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toMatchObject({ q: "lind", done: true, groups: [] });
    loop.ask("lindq", ["Jobs"]);
    expect(last()).toMatchObject({ q: "lindq", done: false, groups: [] });
    vi.advanceTimersByTime(200);
    resolvers[2]!(answer);
    await vi.advanceTimersByTimeAsync(0);
    loop.ask("l", ["Jobs"]);
    expect(last()).toEqual({ q: "l", groups: [], done: true });
    loop.ask("li", ["Jobs"]);
    expect(last()).toMatchObject({ q: "li", done: false, groups: [] });
  });

  it("reads nothing under two letters, and a failed read shows nothing", async () => {
    const call = vi.fn((_p: string, _s: AbortSignal) => Promise.reject<unknown>(new Error("403")));
    const { loop, last } = setup(call);
    loop.ask(" l ", ["Jobs"]);
    await vi.runAllTimersAsync();
    expect(call).not.toHaveBeenCalled();
    expect(last()).toEqual({ q: "l", groups: [], done: true });
    loop.ask("lind", ["Jobs"]);
    await vi.runAllTimersAsync();
    expect(last()).toEqual({ q: "lind", groups: [], done: true });
  });
});

const groups = searchGroups(answer, "lind");

describe("search popup values and keys", () => {
  const m = () => new PopupManager(localStore());

  it("draws the design's rows, selection and tail flag; an empty group is not drawn", () => {
    const v = searchValues(m(), { groups: [...groups, { label: "Notes", rows: [] }], hi: 1 }) as any;
    expect(v.shSrGroups.map((g: any) => g.label)).toEqual(["Jobs", "Addresses"]);
    expect(v.shSrGroups[1].rows[0]).toMatchObject({ id: "sh-sr-1", sel: "true", icon: "shg-pin" });
    expect(v.shSrGroups[0].rows[0].sel).toBe("false");
    expect(v).toMatchObject({ shSrActive: "sh-sr-1", shSrTail: false, shSrTailRows: [] });
    expect(searchValues(m(), { groups: [], hi: -1 })).toMatchObject({ shSrGroups: [], shSrActive: null });
  });

  it("the arrow keys cycle, Esc closes and keeps nothing selected", () => {
    const mm = m();
    const at: number[] = [];
    const key = (k: string, hi: number) => {
      const e = { key: k, target: null, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      searchKey(mm, { total: 2, hi, setHi: (n) => at.push(n), query: "lind", offline: false })(e);
      return e;
    };
    mm.state.open = "P-01" as never;
    key("ArrowDown", -1);
    key("ArrowDown", 1);
    key("ArrowUp", 0);
    key("ArrowUp", 1);
    expect(at).toEqual([0, 0, 1, 0]);
    key("Escape", 0);
    expect(at[at.length - 1]).toBe(-1);
  });
});

describe("the office bag", () => {
  const viewer = viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin" }));
  const base = { viewer, pathname: "/", side: { open: true, touched: false, toggle: () => undefined }, narrow: false, offline: false, keys: true, onKeys: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined, act: NO_PEOPLE, onQuery: () => undefined };
  const state = (s: Partial<SearchState>): SearchState => ({ q: "lind", groups: [], done: true, ...s });
  const make = (query: string, search?: { state: SearchState; hi: number; setHi: () => void }, offline = false) =>
    officeBag(new PopupManager(localStore()), { ...base, query, offline, search }) as any;

  it("shows no sample row; 'Nothing matches' waits for the read of this text", () => {
    expect(make("lind").shSrGroups).toEqual([]);
    expect(make("lind", { state: state({ done: false }), hi: -1, setHi: () => undefined }).shSrNone).toBe(false);
    // the previous groups stay drawn while the next read is in flight, and "Nothing matches" stays off
    const kept = make("lind", { state: state({ q: "lin", groups, done: false }), hi: -1, setHi: () => undefined });
    expect(kept.shSrGroups).toHaveLength(2);
    expect(kept.shSrNone).toBe(false);
    expect(make("lind", { state: state({ q: "lin" }), hi: -1, setHi: () => undefined }).shSrNone).toBe(false);
    expect(make("lind", { state: state({}), hi: -1, setHi: () => undefined }).shSrNone).toBe(true);
    const v = make("lind", { state: state({ groups }), hi: 0, setHi: () => undefined });
    expect(v).toMatchObject({ shSrNone: false, shSrActive: "sh-sr-0" });
    expect(v.shSrGroups).toHaveLength(2);
  });

  it("Enter opens a row only for text that was read: kept rows from the last read are drawn but not opened", () => {
    const click = vi.fn();
    vi.stubGlobal("document", { getElementById: () => ({ click }) });
    try {
      const press = (v: any) => v.shQKey({ key: "Enter", preventDefault: () => undefined, stopPropagation: () => undefined });
      press(make("lind", { state: state({ q: "lin", groups, done: false }), hi: -1, setHi: () => undefined }));
      press(make("lind", { state: state({ q: "lin", groups, done: true }), hi: -1, setHi: () => undefined }));
      expect(click).not.toHaveBeenCalled();
      press(make("lind", { state: state({ groups }), hi: -1, setHi: () => undefined }));
      expect(click).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offline shows the connection line and no rows", () => {
    expect(make("lind", { state: state({}), hi: -1, setHi: () => undefined }, true)).toMatchObject({ shSrOff: true, shSrNone: false });
  });
});
