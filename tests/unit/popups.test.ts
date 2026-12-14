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
import { LIVE_LOCAL, liveValues } from "../../app/shell/popups/live";
import { localStore } from "../../app/shell/popups/state";
import { popupValues } from "../../app/shell/popups/values";
import { viewerFrom, type Viewer } from "../../app/lib/viewer";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";
import { boardLogic } from "./rewritten-logic";

type ScreenModule = { default: Screen; meta: BoardMeta; Page?: Screen; PageBody?: Screen; PageAfter?: Screen };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/*.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
const strip = (html: string) => html.replace(/^(?:<link rel="preload"[^>]*>)+/, "");
/** The test that draws three whole boards with four popups each (12 pairs, each board's modules evaluated afresh) takes
 * 2.9 to 3.5 s alone in the pinned image on 2 cores; it gets its own limit so a loaded CI runner does not fail it at
 * the 5 s default (as in visual-gate.test.ts and shell-bag.test.ts). */
const SLOW_MS = 30_000;

async function load(name: string) {
  vi.resetModules();
  const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
  // A board whose logic was rewritten (tools/port REWRITTEN) mounts the sample build's module (./rewritten-logic.ts).
  return { s, L: await boardLogic(name, logics) };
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
    createElement(DcHost, { file: name, Logic: withInstance(P), screen: (v: Bag) => createElement(SampleOffice, { v, file: name, Page: s.Page!, PageBody: s.PageBody, PageAfter: s.PageAfter!, shared: { Kit, Sheets } }), props }),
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
  }, SLOW_MS);

  // A6: the kit's states drawn by the kit's own pieces (app/sample/kit.ts) equal the design's, markup for markup, for
  // every role: the chip's popover, the reason dialog with its reason left out, the evidence sheet with its fields left
  // out, the send sheet, the hand-off, the stale-edit alert, the panel states, the toasts and the project frame.
  it("the kit's states on the shell template, and the project frame on a project page (A6)", async () => {
    const states: [string, Record<string, unknown>, Record<string, unknown>?][] = [
      ["K1", { shPop: "K1", shAnch: ANCH, kitSet: "CLK10" }],
      ["K6 required", { shPop: "K6", kitReason: { title: "Decline the booking request", label: "Reason for declining", confirm: "Decline", hint: "Roof inspection" }, kitE: { text: "Enter a reason." } }],
      ["K6 list", { shPop: "K6", kitReason: { title: "Retire job", list: ["Went with another roofer", "Other"] }, kitF: { list: "Other", text: "" }, kitE: { text: "Say what happened." } }],
      ["K7 required", { shPop: "K7", kitEv: { what: "Signed copy of quote v1, P-1041", version: 1, confirm: "Save the signed copy" }, kitE: { file: "Choose the signed file first.", came: "Choose how it came back.", when: "Enter the date and time, like Nov 14, 10:12 am." } }],
      ["P-31", { shPop: "P-31", kitSend: { doc: "contract-1039" } }],
      ["P-31 no mail", { shPop: "P-31", kitSend: { doc: "contract-1039", noMail: true } }],
      ["P-30", { shPop: "P-30" }],
      ["K4 stale", { shPop: "P-18", kitStale: true }],
      ["K5 busy", { shPop: "P-18", kitBusy: true }],
      ["K13 recorded", { shToast: { text: "Recorded · Deposit for P-1036", undo: false, ms: 4000, id: 1, link: null } }],
      ["frame and More", { kitFrameShow: true, shPop: "FRMORE", shAnch: ANCH }],
      ["retrying", { shPanelRetry: "loading" }],
      ["unavailable", {}, { panelState: "unavailable" }],
      ["first use, offline", {}, { panelState: "first use", connection: "offline" }],
    ];
    for (const viewAs of ["owner", "sales-gabe", "gc"]) {
      for (const [what, patch, extra] of states) {
        const [ours, design] = await both("_Shell", viewAs, patch, extra ?? {});
        expect(ours, `${viewAs}: ${what}`).toBe(design);
      }
    }
    for (const viewAs of ["owner", "pm", "sales-gabe", "gc"]) {
      for (const name of ["Project-Closeout", "Survey2-Quote", "Project-Payments"]) {
        const [ours, design] = await both(name, viewAs, { shPop: "FRMORE", shAnch: ANCH });
        expect(ours, `${viewAs}: ${name}`).toBe(design);
      }
    }
  }, SLOW_MS * 2);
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

  // A5, review 5: a rail tool dragged free stayed where it was dropped when the window got narrower or shorter, partly
  // or wholly outside it; and a docked one kept its old top after a change of the window's height alone.
  it("a resize brings a free rail tool back inside the window, 8 px clear, and draws a docked one again on a height change", () => {
    let W = 1440;
    let H = 900;
    const tab = { getBoundingClientRect: () => ({ left: W - 60, right: W - 20, top: 400, bottom: 440, height: 40 }) };
    const pop = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 424 }) };
    vi.stubGlobal("document", { getElementById: (id: string) => (id === "rt-tab-notes" ? tab : id === "rt-pop" ? pop : null), querySelector: () => null, activeElement: null });
    vi.stubGlobal("window", {
      scrollX: 0,
      scrollY: 0,
      get innerHeight() {
        return H;
      },
      get innerWidth() {
        return W;
      },
    });
    try {
      const { m, store } = mgr();
      m.railOpen("P-11");
      store.flush();
      store.set({ toolPos: { x: 939, y: 287 } });
      const at = () => store.get().toolPos;
      // Still fits: unchanged.
      W = 1300;
      m.resized();
      expect(at(), "fits at 1300").toEqual({ x: 939, y: 287 });
      // Narrower: the right edge 8 px inside the window, as dragMove keeps it.
      W = 1024;
      m.resized();
      expect(at(), "at 1024").toEqual({ x: 1024 - 320 - 8, y: 287 });
      W = 768;
      m.resized();
      expect(at(), "at 768").toEqual({ x: 768 - 320 - 8, y: 287 });
      // Wider again: it stays where the narrower window put it.
      W = 1440;
      m.resized();
      expect(at(), "wider again").toEqual({ x: 440, y: 287 });
      // Low, then a shorter window: the foot 8 px inside; a window shorter than the popup puts its top at 8.
      store.set({ toolPos: { x: 400, y: 627 } });
      H = 560;
      m.resized();
      expect(at(), "at 560 tall").toEqual({ x: 400, y: 560 - 424 - 8 });
      H = 400;
      m.resized();
      expect(at(), "at 400 tall").toEqual({ x: 400, y: 8 });
      // At 600 and narrower the shell sheet's rule places it: toolPos is left alone.
      H = 900;
      store.set({ toolPos: { x: 900, y: 287 } });
      W = 600;
      m.resized();
      expect(at(), "at 600").toEqual({ x: 900, y: 287 });

      // Docked: a change of the window's height alone draws it again, at the top the new height gives.
      W = 1440;
      H = 900;
      m.redock();
      store.flush();
      m.resized();
      let draws = 0;
      const off = store.subscribe(() => draws++);
      const top = () => /top:(\d+)px/.exec(popupValues(m, { link: (f, h) => f + h, offline: false, asOf: "" }).shPopStyle as string)![1];
      expect(top(), "docked at 900 tall: the button's middle less 30").toBe("390");
      H = 600;
      m.resized();
      expect(draws, "a height change alone draws it again").toBeGreaterThan(0);
      expect(top(), "docked at 600 tall: 452 above the foot").toBe("148");
      const before = draws;
      m.resized();
      expect(draws, "no change, no draw").toBe(before);
      // The height changes while no rail tool is open, then comes back to the last height seen with one open: the
      // docked tool opened in between is still drawn again (the height is kept on every resize).
      m.close(true, true);
      store.flush();
      H = 900;
      m.resized();
      m.railOpen("P-11");
      store.flush();
      expect(top(), "opened docked at 900 tall").toBe("390");
      const reopened = draws;
      H = 600;
      m.resized();
      expect(draws, "back at 600 tall after a change made with no tool open: drawn again").toBeGreaterThan(reopened);
      expect(top(), "and at the top 600 tall gives").toBe("148");
      off();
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
  const viewer = (role: "owner_admin" | "estimator"): Viewer => viewerFrom(viewerRecord({ userId: "u", name: "Pat Example", role, companyName: "Example Roofing" }));
  const values = (v: Viewer) => {
    const store = localStore();
    const m = new PopupManager(store);
    return liveValues(m, { viewer: v, query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: LIVE_LOCAL, onLocal: () => undefined });
  };

  it("Settings: the Owner/Admin gets the revenue switches and held settings; an Estimator gets their own access", () => {
    expect(values(viewer("owner_admin"))).toMatchObject({ shSetOwner: true, shSetRead: false, shSetTitle: "Settings" });
    expect(values(viewer("estimator"))).toMatchObject({ shSetOwner: false, shSetRead: true });
    // No seat has a list of its own: until the choices are read there is no row.
    expect(values(viewer("estimator")).shNfmRows).toEqual([]);
  });

  it("View as is offered to nobody until A16b; renaming and adding a company or team is the Owner's alone (A13)", () => {
    for (const r of ["owner_admin", "estimator"] as const) expect(values(viewer(r))).toMatchObject({ shCanViewAs: false, shVaRows: [] });
    expect(values(viewer("owner_admin")).shOrgEdit).toBe(true);
    expect(values(viewer("estimator")).shOrgEdit).toBe(false);
  });

  it("no list carries a row before its source exists: no sample data", () => {
    const v = values(viewer("owner_admin"));
    for (const k of ["shSrGroups", "shNtRows", "shCalItems", "shActs", "shRevRows", "shSetRows", "shAccRows", "shNotesPinned", "shNotesRecent", "shTaskGroups"]) expect(v[k], k).toEqual([]);
    expect((v.shLangRows as { label: string }[]).map((x) => x.label), "the design's two languages (A39a)").toEqual(["English", "Español"]);
    expect(v.shBookShow).toBe(false);
    expect((v.shNewItems as { label: string }[]).map((x) => x.label)).toEqual(["New task", "New note"]);
  });
});
