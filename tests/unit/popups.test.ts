// A5: the office frame's popups match the pinned shell template with each popup open. Each office page is rendered
// whole twice with the same design state (a popup open, its anchor, a dragged mini popup, the discard question, a
// toast): once as the design's own board, on its own popup manager, and once inside the real office frame
// (app/shell/Frame.tsx), whose popup values come from the frame's manager (app/shell/popups/). The markup must be the
// same, character for character, for every role the design draws. The pixel gate (tests/visual) checks the pixels
// in the browser; this checks every popup and role cheaply.
//
// Then the manager itself, on the office layout's own store: one popup at a time, the discard question, the toast's
// clock and Undo, and the rail mini popup's dock; and what the office layout's popups show for each role.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { Kit, Sheets } from "../../app/ui/generated/_shell";
import type { Bag } from "../../app/ui/runtime";
import { SampleOffice, withInstance } from "../../app/sample/office";
import { PopupManager, POPUP_IDS } from "../../app/shell/popups/manager";
import { LIVE_LOCAL, liveValues, NOTICES_FOR } from "../../app/shell/popups/live";
import { localStore } from "../../app/shell/popups/state";
import { popupValues } from "../../app/shell/popups/values";
import { viewerFrom, type Viewer } from "../../app/lib/viewer";

type ScreenModule = { default: Screen; meta: BoardMeta; Page?: Screen; PageAfter?: Screen };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/*.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
const strip = (html: string) => html.replace(/^(?:<link rel="preload"[^>]*>)+/, "");

async function load(name: string) {
  vi.resetModules();
  const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
  const l = await logics[`../../app/ui/legacy/${name}.logic.ts`]!();
  return { s, L: l.default };
}

/** The logic with `patch` merged into its first state (the design's names). */
function prepped(L: LogicClass, patch: Record<string, unknown>): LogicClass {
  return class extends L {
    constructor(p?: Record<string, unknown>) {
      super(p);
      this.state = { ...this.state, ...patch };
    }
  };
}

/** The design's whole board and the same board inside the real office frame, for one state. */
async function both(name: string, viewAs: string, patch: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<[string, string]> {
  const { s, L } = await load(name);
  const props = boardProps(s.meta, { viewAs, ...extra });
  const P = prepped(L, patch);
  const whole = renderToStaticMarkup(createElement(DcHost, { file: name, Logic: P, screen: s.default, props }));
  const inFrame = renderToStaticMarkup(
    createElement(DcHost, { file: name, Logic: withInstance(P), screen: (v: Bag) => createElement(SampleOffice, { v, file: name, Page: s.Page!, PageAfter: s.PageAfter!, shared: { Kit, Sheets } }), props }),
  );
  return [strip(inFrame), strip(whole)];
}

const ANCH = { left: 420, right: 610, top: 58, ttop: 12, mid: 32, rl: 1386 };
const TOAST = { text: "Note saved", undo: true, ms: 6000, id: 1, link: null };

describe("each shell popup inside the real office frame equals the design's (A5)", () => {
  for (const id of POPUP_IDS) {
    it(`${id} open on the Dashboard, as the Owner`, async () => {
      // The connection popup is the offline pill's.
      const [ours, design] = await both("Artboard-brj7", "owner", { shPop: id, shAnch: ANCH, shQ: "lind" }, id === "CONN" ? { connection: "offline" } : {});
      expect(design, `${id} is drawn`).toMatch(/data-sh-pop="|id="rt-pop"|class="sh-modal"/);
      expect(ours).toBe(design);
    });
  }

  for (const viewAs of ["pm", "sales-gabe", "sales-eli", "gc"]) {
    for (const id of ["P-06", "P-07", "P-08", "P-09", "P-10", "P-13", "P-14"]) {
      it(`${id} open on the Dashboard, as ${viewAs}`, async () => {
        const [ours, design] = await both("Artboard-brj7", viewAs, { shPop: id, shAnch: ANCH });
        expect(ours).toBe(design);
      });
    }
  }

  it("a rail mini popup dragged free, the profile menu's View as open, the discard question and a toast", async () => {
    for (const patch of [
      { shPop: "P-11", shAnch: ANCH, shToolPos: { x: 412.4, y: 230.6 } },
      { shPop: "P-07", shAnch: ANCH, shVa: true },
      { shPop: "P-03a", shAnch: ANCH, shDraft: "Renamed", shDraft0: "DeYoung Contracting", shDirty: true, shAsk: true },
      { shPop: "P-03a", shAnch: ANCH, shErr: "Enter a company name." },
      { shToast: TOAST },
      { shToast: { ...TOAST, undo: false, text: "Recorded · Paid", link: { href: "Index.dc.html", label: "Open" } } },
    ]) {
      const [ours, design] = await both("Artboard-brj7", "owner", patch);
      expect(ours, JSON.stringify(patch)).toBe(design);
    }
  });

  it("the shell template and the Tools page, with a rail tool open", async () => {
    for (const name of ["_Shell", "Tools", "Pipeline"]) {
      for (const id of ["P-10", "P-12", "P-09", "P-07"]) {
        const [ours, design] = await both(name, "owner", { shPop: id, shAnch: ANCH });
        expect(ours, `${name} ${id}`).toBe(design);
      }
    }
  });
});

describe("the popup manager on the office layout's own store (A5)", () => {
  const mgr = () => {
    const store = localStore();
    return { store, m: new PopupManager(store) };
  };

  it("holds one popup at a time; a toggle closes its own; a close clears the anchor and the fold", () => {
    const { m, store } = mgr();
    m.open("P-07", null);
    m.store.set({ va: true });
    m.open("P-06", null);
    expect(store.get()).toMatchObject({ open: "P-06", va: false });
    m.toggle("P-06", null);
    expect(store.get()).toMatchObject({ open: null, anch: null, va: false });
  });

  it("asks before typing in a sheet is lost: Keep editing keeps the sheet, Discard closes it", () => {
    const { m, store } = mgr();
    m.open("P-03a", null);
    store.set({ dirty: true });
    m.close();
    expect(store.get()).toMatchObject({ open: "P-03a", ask: true });
    m.askKeep();
    expect(store.get()).toMatchObject({ open: "P-03a", ask: false });
    m.close();
    m.askDiscard();
    store.flush();
    expect(store.get()).toMatchObject({ open: null, ask: false, dirty: false });
  });

  it("a rail tool opens docked; the dock button docks a free one again", () => {
    const { m, store } = mgr();
    store.set({ toolPos: { x: 300, y: 200 } });
    m.railOpen("P-12");
    expect(store.get()).toMatchObject({ open: "P-12", toolPos: null });
    store.set({ toolPos: { x: 300, y: 200 } });
    expect(popupValues(m, { link: (f, h) => f + h, offline: false, asOf: "" })).toMatchObject({ shPopFree: true, shPopDocked: false, shPopCls: " is-free", shPopStyle: "left:300px;top:200px" });
    m.redock();
    expect(popupValues(m, { link: (f, h) => f + h, offline: false, asOf: "" })).toMatchObject({ shPopFree: false, shPopDocked: true, shPopCls: "", shToolTitle: "Tasks", shToolFullHref: "Tools#tool-tasks" });
  });

  // A5, review 4: a rail tool dragged free, then docked again after the window changed width, was placed from its
  // button as measured in the old window (thrown off the screen when narrower, away from the rail when wider).
  it("a free rail tool docked after the window changed width is placed from its rail button as it is now", () => {
    let rl = 1380;
    let W = 1440;
    const tab = { getBoundingClientRect: () => ({ left: rl, right: rl + 40, top: 120, bottom: 160, height: 40 }) };
    vi.stubGlobal("document", { getElementById: (id: string) => (id === "rt-tab-notes" ? tab : null), querySelector: () => null, activeElement: null });
    vi.stubGlobal("window", {
      scrollX: 0,
      scrollY: 0,
      innerHeight: 900,
      get innerWidth() {
        return W;
      },
    });
    try {
      const at = (m: PopupManager) => popupValues(m, { link: (f, h) => f + h, offline: false, asOf: "" }).shPopStyle as string;
      for (const how of ["resize then dock", "dock with no resize event"] as const) {
        for (const [w, r] of [
          [1024, 964],
          [1280, 1222],
        ] as const) {
          rl = 1380;
          W = 1440;
          const { m, store } = mgr();
          m.railOpen("P-11");
          store.flush();
          expect(store.get().anch).toMatchObject({ rl: 1380 });
          store.set({ toolPos: { x: 439, y: 200 } });
          W = w;
          rl = r;
          if (how === "resize then dock") {
            m.resized();
            expect(store.get().toolPos, "a free popup keeps its place on a resize").toEqual({ x: 439, y: 200 });
          }
          m.redock();
          store.flush();
          expect(store.get(), `${how} at ${w}`).toMatchObject({ open: "P-11", toolPos: null, anch: { rl: r } });
          // right = window width - the button's left edge + 10: 10 px left of the button, inside the window.
          expect(at(m), `${how} at ${w}`).toContain("right:" + (w - r + 10) + "px");
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the toast: six seconds with Undo, four without, held while hovered, Undo runs once", () => {
    vi.useFakeTimers();
    try {
      const { m, store } = mgr();
      let undone = 0;
      m.toast.show("Note saved", () => undone++);
      store.flush();
      expect(store.get().toast).toMatchObject({ text: "Note saved", undo: true, ms: 6000 });
      const v = m.toast.values() as Record<string, () => void>;
      v.shToastHold!();
      vi.advanceTimersByTime(10_000);
      expect(store.get().toast).not.toBeNull();
      v.shToastGo!();
      vi.advanceTimersByTime(5_999);
      expect(store.get().toast).not.toBeNull();
      vi.advanceTimersByTime(1);
      expect(store.get().toast).toBeNull();
      m.toast.show("Paid", null, true);
      store.flush();
      expect(store.get().toast).toMatchObject({ text: "Recorded · Paid", undo: false, ms: 4000 });
      m.toast.show("Task done", () => undone++);
      (m.toast.values() as Record<string, () => void>).shToastUndoDo!();
      (m.toast.values() as Record<string, () => void>).shToastUndoDo!();
      expect(undone).toBe(1);
      expect(store.get().toast).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what the office layout's popups show, by role (permissions.md; A5)", () => {
  const viewer = (role: "owner_admin" | "estimator"): Viewer => viewerFrom({ userId: "u", name: "Pat Example", role, companyName: "Example Roofing" });
  const values = (v: Viewer) => {
    const store = localStore();
    const m = new PopupManager(store);
    return liveValues(m, { viewer: v, query: "", offline: false, keys: true, onKeys: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined });
  };

  it("Settings: the Owner/Admin gets the revenue switches and held settings; an Estimator gets their own access", () => {
    expect(values(viewer("owner_admin"))).toMatchObject({ shSetOwner: true, shSetRead: false, shSetTitle: "Settings" });
    expect(values(viewer("estimator"))).toMatchObject({ shSetOwner: false, shSetRead: true });
    expect(values(viewer("estimator")).shNfmRows).toEqual(NOTICES_FOR.sales.map((t) => ({ t })));
  });

  it("View as and renaming a company or team are offered to nobody until their tasks (A16b, A13)", () => {
    for (const r of ["owner_admin", "estimator"] as const) expect(values(viewer(r))).toMatchObject({ shCanViewAs: false, shOrgEdit: false, shVaRows: [] });
  });

  it("no list carries a row before its source exists: no sample data", () => {
    const v = values(viewer("owner_admin"));
    for (const k of ["shSrGroups", "shNtRows", "shCalItems", "shActs", "shRevRows", "shSetRows", "shAccRows", "shNotesPinned", "shNotesRecent", "shTaskGroups"]) expect(v[k], k).toEqual([]);
    expect((v.shLangRows as { label: string }[]).map((x) => x.label), "English, the one language until A39a").toEqual(["English"]);
    expect(v.shBookShow).toBe(false);
    expect((v.shNewItems as { label: string }[]).map((x) => x.label)).toEqual(["New task", "New note"]);
  });
});
