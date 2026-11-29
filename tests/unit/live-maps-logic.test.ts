// The draft's live Maps board (map toolbar, 2026-11-28; draft/live-maps.ts): the subclass of the pinned Maps logic and
// its one bag pass. Built over the real generated Maps logic with synthetic packs (no packed public data in a test):
// every overridden method names a pinned one, the packed day lists under its own date and is exempt from the Period
// tile, the status line, label, Map key and Layers rows take their live forms, the failure bag shows the pinned panel,
// and no sample pin, office or drawn mark is placed on a real place.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { boardProps, type LogicClass } from "../../app/ui/dc";
import { radarBandCells, STORM_KEY, type StormPoint } from "../../app/map/storm-day";
import { MARK_MOVE_RADII, RAIL_MOVE_RADII } from "../../app/map/live-map";
import { INITIAL_TOOL_STATE, LASSO_TAP_HINT, TOOL_WORDS } from "../../app/map/tools";
import { liveMapLabel, statusLine } from "../../app/map/zoom-bands";
import { BUILDING_STATUSES } from "../../fixtures/canvas/registry";
import { captionWords, liveMapsClass, NOT_PACKED, onMedia, PACKED, patchBag, PHONE, pointsInside, RT, sampleFeet } from "../../draft/live-maps";
import { sampleDay } from "../../draft/pack-load";

type Logic = Record<string, any>;

// Synthetic reports on the sample date: two hail (one size unknown), one wind of 61 mph, one wind of unknown speed.
const REPORTS: StormPoint[] = [
  { id: "h1", kind: "hail", time: "2025-07-10T05:42:00Z", magnitude: 1, place: "Synthetic 1", county: "Minnehaha", lat: 43.53, lon: -96.75, preliminary: true },
  { id: "h2", kind: "hail", time: "2025-07-10T05:50:00Z", magnitude: null, place: "Synthetic 2", county: "Minnehaha", lat: 43.54, lon: -96.74 },
  { id: "w1", kind: "wind", time: "2025-07-10T05:44:00Z", magnitude: 61, place: "Synthetic 3", county: "Minnehaha", lat: 43.55, lon: -96.73 },
  { id: "w2", kind: "wind", time: "2025-07-10T05:46:00Z", magnitude: null, place: "Synthetic 4", county: "Minnehaha", lat: 43.56, lon: -96.72 },
];
const BOUNDS = { west: -96.8, south: 43.5, east: -96.7, north: 43.6 };
const VIEW = { center: [-96.75, 43.55], zoom: 15, band: 1, pointsInView: 42, bounds: BOUNDS, outsideStoredArea: false };

let Maps: LogicClass;
let meta: { props: Record<string, unknown> };
let Live: new (props?: Record<string, unknown>) => Logic;

function packs() {
  const host = { style: { setProperty() {} }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
  return {
    manifest: { files: [] },
    day: sampleDay("2025-07-09", REPORTS, true),
    reports: REPORTS,
    radarGeo: radarBandCells({ west: -96.75, north: 43.55, nx: 2, ny: 2, dlon: 0.01, dlat: 0.01, units: "mm", values: [10, 30, 60, -3] }),
    radarBox: [-96.755, 43.535, -96.735, 43.555],
    outlook: { type: "FeatureCollection", features: [] },
    outlookValid: "forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am",
    stored: [-97.05, 43.35, -96.45, 43.75],
    aerial: null,
    checked: { reports: "Nov 28, 2026", radar: "Nov 28, 2026" },
    aerialDates: ["2023-08-29", "2023-09-19", "2023-10-02"],
    hosts: { mapHost: host, uiHost: host },
  };
}

function board(mode: "live" | "failed" = "live"): Logic {
  RT.mode = mode;
  RT.packs = packs() as never;
  return new Live(boardProps(meta as never, {}));
}

beforeAll(async () => {
  Maps = (await import("../../app/ui/legacy/Maps.logic")).default as unknown as LogicClass;
  meta = (await import("../../app/ui/generated/Maps")).meta as never;
  Live = liveMapsClass(Maps) as never;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the live Maps logic overrides only pinned methods", () => {
  it("names a method of the pinned Maps logic for every override", () => {
    const own = Object.getOwnPropertyNames(Live.prototype).filter((n) => n !== "constructor" && !/^rt[A-Z]/.test(n));
    expect(own.length).toBeGreaterThan(15);
    for (const name of own) expect(typeof (Maps.prototype as Logic)[name], name).toBe("function");
    for (const name of ["pageState", "pgHash", "renderVals", "componentDidMount", "componentDidUpdate", "componentWillUnmount", "pgDayList", "pgDayOn", "pgDaySet", "pgRepsOn", "pgMapCfg", "kitMapZoom", "kitMapPick", "pgSelect", "pgShowMe", "pgStartPin", "pgPinTap", "pgReset"]) {
      expect(own, name).toContain(name);
    }
  });
});

describe("the packed sample day", () => {
  it("lists under its own date and label, exempt from the Period tile", () => {
    const L = board();
    const day = (RT.packs as unknown as { day: Logic }).day;
    expect(day).toMatchObject({ date: "2025-07-09", label: "Wed Jul 9, 2025", hail: 2, largest: "1.00 in", wind: 2, windNote: "largest 61 mph (1 speed unknown)", radar: "radar estimate stored" });
    const all = { pgKinds: { Hail: true, Wind: true, Tornado: true }, pgSize: "Any size" };
    for (const pgPer of ["30 days", "12 months", "5 years"]) expect(L.pgDayList({ ...all, pgPer })).toEqual([day]);
    // The size tile still applies: past the day's largest size only its wind reports keep it listed.
    expect(L.pgDayList({ ...all, pgPer: "12 months", pgSize: "1.75 in or more" })).toEqual([day]);
    expect(L.pgDayList({ pgKinds: { Hail: true, Wind: false, Tornado: true }, pgPer: "12 months", pgSize: "1.75 in or more" })).toEqual([]);
  });

  it("reads #storms= for a packed day, and opens the packed day for the drawn Nov 13 of the pinned links, saying so", () => {
    vi.stubGlobal("window", { location: { hash: "#storms=2025-07-09" } });
    expect(board().state.pgDay).toBe("2025-07-09");
    expect(board().state.pgMsg).toBe("");
    vi.stubGlobal("window", { location: { hash: "#storms=2026-11-13" } });
    const L = board();
    expect(L.state.pgDay).toBe("2025-07-09");
    expect(L.state.pgTab).toBe("storms");
    expect(L.state.pgMsg).toBe("Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.");
  });

  it("puts the day's reports on the map by the tiles (D113.13)", () => {
    const L = board();
    const day = (RT.packs as unknown as { day: Logic }).day;
    expect(L.pgRepsOn({ pgKinds: { Hail: true, Wind: true, Tornado: true }, pgSize: "Any size" }, day).map((r: StormPoint) => r.id)).toEqual(["h1", "h2", "w1", "w2"]);
    expect(L.pgRepsOn({ pgKinds: { Hail: true, Wind: false, Tornado: true }, pgSize: "1.75 in or more" }, day)).toEqual([]);
  });
});

describe("the bag on the live map", () => {
  function ready(patch: Logic = {}) {
    const L = board();
    L.setState({ rtMode: "ready", rtView: VIEW, pgTab: "storms", pgDay: "2025-07-09", ...patch });
    return { L, v: L.renderVals() };
  }

  it("draws no sample pin, office, dot, bubble or mark on a real place", () => {
    const { L, v } = ready();
    expect(L.pgMapCfg()).toMatchObject({ pins: [], buildings: false, index: false, hail: false, wind: false, office: false, marks: [] });
    expect(v.kitMap).toMatchObject({ pins: [], dots: [], bubbles: [], leads: [], marks: [], labels: [], office: false, gSty: "display:none" });
    const legend = v.kitMap.legend.map((g: { t: string }) => g.t);
    expect(legend).not.toContain("Office");
    expect(legend).not.toContain("Saved property: the pin shows its step");
    expect(legend.some((t: string) => /Nov 13/.test(t))).toBe(false);
  });

  it("gives the status line, label and Map key their live forms", () => {
    const { v } = ready();
    expect(v.kitMap.status).toBe(statusLine(1, 42));
    expect(v.kitMap.status).toBe("District view: 42 buildings drawn as dots. Tap a dot to open it.");
    expect(v.kitMap.aria).toBe(liveMapLabel(true));
    // K1: the door statuses while building dots show (every index building is Not visited), then the day's radar lines.
    expect(v.kitMap.legend.map((g: { t: string }) => g.t)).toEqual([...BUILDING_STATUSES, "Jul 9 radar hail: under 1 in", "Jul 9 radar hail: 1 in to under 2 in", "Jul 9 radar hail: 2 in and larger", STORM_KEY.windMark]);
    expect(v.kitMap.legend[0]).toEqual({ cls: "kit-dot kit-s0", t: "Not visited" });
    expect(v.pgWrapCls).toContain(" rt-live");
    expect(v.pgWrapCls).not.toContain("is-aerq");
  });

  it("keeps the pinned Layers rows and adds the two of the decision 2 line, off at first", () => {
    const { v } = ready();
    expect(v.pgLayers.map((r: { label: string }) => r.label)).toEqual(["Building dots", "My properties", "Canvass status colors", "Storm reports", "Radar estimates", "Weather service warnings", "Storm outlook"]);
    expect(v.pgLayers.slice(5).map((r: { on: string }) => r.on)).toEqual(["false", "false"]);
    expect(v.pgLayers.slice(3, 5).map((r: { dis: boolean }) => r.dis)).toEqual([false, false]);
  });

  it("names the sample day in its row, the On the map box and the Storm key", () => {
    const { v } = ready();
    expect(v.pgDayRows.map((r: { title: string }) => r.title)).toEqual(["Storm day Wed Jul 9, 2025 (sample day)"]);
    expect(v.pgOn.label).toBe("Wed Jul 9, 2025");
    expect(v.pgOn.stat).toBe("Wed Jul 9, 2025: 2 hail reports shown as points; 2 wind reports, largest 61 mph (1 speed unknown), shown as points. Radar hail estimates are shaded in three size bands.");
    expect(v.pgOn.select).toBe("");
    expect(v.pgOn.watch).toBe("");
    expect(v.pgOn.key.map((k: { t: string }) => k.t)).toEqual([STORM_KEY.hail, STORM_KEY.wind, STORM_KEY.windUnknown, STORM_KEY.radar, STORM_KEY.outsideStored]);
    // S0e: packed, not "checked" against the sample clock; the pack holds no report archive.
    expect(v.pgFresh.map((r: { v: string }) => r.v)).toEqual(["packed for this draft on Nov 28, 2026", "unavailable at the last check (not in the pack)", "packed for this draft on Nov 28, 2026"]);
    expect([PACKED, NOT_PACKED]).toEqual(["packed for this draft on ", "unavailable at the last check (not in the pack)"]);
  });

  it("counts the wind reports in view, as hail is counted, and says each unknown speed (decision 9 (a))", () => {
    // Only w2 (unknown speed) in view.
    const { v } = ready({ rtView: { ...VIEW, bounds: { west: -96.725, south: 43.555, east: -96.7, north: 43.6 } } });
    expect(v.pgOn.stat).toBe("Wed Jul 9, 2025: 0 hail reports shown as points; 1 wind report, speed unknown, shown as a point. Radar hail estimates are shaded in three size bands.");
    // Only the hail in view: no wind clause.
    const h = ready({ rtView: { ...VIEW, bounds: { west: -96.76, south: 43.525, east: -96.745, north: 43.535 } } }).v;
    expect(h.pgOn.stat).toBe("Wed Jul 9, 2025: 1 hail report shown as points. Radar hail estimates are shaded in three size bands.");
  });

  it("names a report by when it came in and notes it as an early report (S0b, R2)", () => {
    const { v } = ready({ pgRep: "h1" });
    expect(v.pgRepV.line).toBe("Hail · 1.00 in reported · Thu Jul 10, 12:42 am · Synthetic 1 · Minnehaha County · early report");
    expect(ready({ pgRep: "w2" }).v.pgRepV.line).toBe("Wind · speed unknown · Thu Jul 10, 12:46 am · Synthetic 4 · Minnehaha County");
  });

  it("leaves Do not knock out of the GC's Map key (K1)", () => {
    const { v } = ready({ shWho: "gc" });
    const t = v.kitMap.legend.map((g: { t: string }) => g.t);
    expect(t).toContain("Not visited");
    expect(t).not.toContain("Do not knock");
  });

  it("says the archived outlook is a sample, in the box and in the summary (R2)", () => {
    const { v } = ready({ pgDay: null, pgLay: { dots: true, props: true, colour: true, reports: true, radar: true, warn: false, outlook: true } });
    expect(v.kitMap.summary).toBe("The map shows the Jul 9, 2025 storm outlook (a forecast).");
    expect(v.rt.notes).toContain("The storm outlook is a sample, packed for this draft: a forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am.");
    expect(v.kitMap.legend.map((g: { t: string }) => g.t)).toContain(STORM_KEY.outlook);
  });

  it("gives the aerial photo's flight dates in the credits popover, from the pack", () => {
    RT.mode = "live";
    RT.packs = { ...packs(), aerial: { city: [-96.86, 43.45, -96.59, 43.63], near: [-96.798, 43.5346, -96.7813, 43.5446] } } as never;
    const L = new Live(boardProps(meta as never, {}));
    L.setState({ rtMode: "ready", rtView: VIEW });
    const rows = L.renderVals().pgCreditRows.map((r: { t: string }) => r.t);
    expect(rows).toContain("Federal aerial survey, flown August 29, 2023 to October 2, 2023");
    expect(rows).toContain("National storm reports · packed for this draft on Nov 28, 2026");
    expect(rows.some((t: string) => /September 19, 2023$/.test(t))).toBe(false);
  });

  it("adds the stored-area note while the view crosses its edge (§5.3)", () => {
    const { v } = ready({ rtView: { ...VIEW, outsideStoredArea: true } });
    expect(v.pgOn.stat).toMatch(/Part of the view is outside the stored storm area: no storm data there, not “no hail”\.$/);
  });

  it("draws the rail only once the map is ready, with the roles of decision 6 (a)", () => {
    const loading = board();
    expect(loading.renderVals().rt).toBeNull();
    const { v } = ready();
    expect(v.rt.model.buttons.map((b: { label: string }) => b.label)).toEqual(["Select", "Measure distance", "Measure area", "Lasso select", "Draw territory", "Drop pin"]);
    const gc = board();
    gc.setState({ rtMode: "ready", rtView: VIEW, shWho: "gc" });
    expect(gc.renderVals().rt.model.buttons.map((b: { label: string }) => b.label)).toEqual(["Select", "Measure distance", "Measure area", "Lasso select"]);
  });
});

describe("the aerial caption's words (B4, R1)", () => {
  const TAIL = " Check the pin is on the right building: roofs changed since then will not show.";
  it("keeps the pinned forms while the date is checked or unknown, with the sample's own size, and no size where no photo is held", () => {
    RT.packs = { ...packs(), aerial: { city: [-96.86, 43.45, -96.59, 43.63], near: [-96.798, 43.5346, -96.7813, 43.5446] } } as never;
    expect(captionWords({ kitMapV: { aerial: false } }, false)).toBe("");
    expect(captionWords({ kitMapV: { aerial: true }, rtView: VIEW }, false)).toBe("Aerial photo flown: checking (about 11 ft per pixel in this sample)." + TAIL);
    expect(captionWords({ kitMapV: { aerial: true }, rtView: VIEW, rtAer: -1 }, false)).toBe("Aerial photo flown: unknown (about 11 ft per pixel in this sample)." + TAIL);
    expect(captionWords({ kitMapV: { aerial: true }, rtView: VIEW }, true)).toBe("Aerial photo flown: unknown (about 11 ft per pixel in this sample)." + TAIL);
    // Outside the sample's photos: the date is unknown and no photo size is given (R1).
    expect(captionWords({ kitMapV: { aerial: true }, rtView: { ...VIEW, center: [-96.5, 43.7] } }, false)).toBe("Aerial photo flown: unknown." + TAIL);
  });

  it("gives the sample's own photo size where it holds a coarser copy than the flight", () => {
    RT.packs = { ...packs(), aerial: { city: [-96.86, 43.45, -96.59, 43.63], near: [-96.798, 43.5346, -96.7813, 43.5446] } } as never;
    const nearC = [-96.79, 43.54];
    // The city copy is z14 at every zoom; the neighbourhood is full detail from tile zoom 17 (map zoom 15.5).
    expect(sampleFeet({ center: [-96.73, 43.55], zoom: 17 })).toBe(11);
    expect(sampleFeet({ center: nearC, zoom: 13 })).toBe(11);
    expect(sampleFeet({ center: nearC, zoom: 14 })).toBe(6);
    expect(sampleFeet({ center: nearC, zoom: 15 })).toBe(3);
    expect(sampleFeet({ center: nearC, zoom: 16 })).toBeNull();
  });
});

describe("the failure bag (T13)", () => {
  it("shows the pinned failure panel and nothing on a map", () => {
    const L = board("failed");
    expect(L.state.rtMode).toBe("failed");
    L.setState({ pgDay: "2025-07-09" });
    const v = patchBag(L, Maps.prototype.renderVals.call(L));
    expect(v.kitMapShow).toBe(false);
    expect(v.pgMapDown).toBe(true);
    expect(v.pgOn).toBeNull();
    expect(v.rt).toBeNull();
    expect(typeof v.pgRetry).toBe("function");
    expect(v.pgDayRows[0].act).toBe("Put it on the map");
  });

  it("opens New lead without a pin, and asks for no position", () => {
    const L = board("failed");
    L.kitOpen = vi.fn();
    L.pgStartPin(null);
    expect(L.state.pgPin).toBe(false);
    expect(L.kitOpen).toHaveBeenCalledWith("P-15", null, {}, { kitLeadPrefill: { stormDay: "" } });
    L.pgShowMe();
    expect(L.state.pgMe).toBe(false);
  });
});

describe("counting a drawn shape", () => {
  it("counts the building points inside a ring", () => {
    const index = { count: 3, positions: new Float64Array([-96.75, 43.55, -96.74, 43.56, -96.6, 43.6]) };
    expect(pointsInside(index, [[-96.76, 43.54], [-96.73, 43.54], [-96.73, 43.57], [-96.76, 43.57]])).toBe(2);
    expect(pointsInside(index, [[-96.76, 43.54], [-96.73, 43.54]])).toBe(0);
  });
});

describe("the phone (MT5, 2026-11-29; P10 Proposed)", () => {
  function ready(patch: Logic = {}) {
    const L = board();
    L.setState({ rtMode: "ready", rtView: VIEW, ...patch });
    return L;
  }
  const area = { tool: "measure-area", points: [[-96.75, 43.55]], done: false, problem: null };

  it("opens the tool grid with the Tools button, and closes it when a tool or a panel is chosen or the map is pressed", () => {
    const L = ready({ rtPhone: true });
    expect(L.state.rtGrid).toBe(false);
    expect(L.renderVals().rt).toMatchObject({ phone: true, grid: false });
    L.renderVals().rt.gridTog();
    expect(L.state.rtGrid).toBe(true);
    expect(L.renderVals().rt.grid).toBe(true);
    L.renderVals().rt.gridTog();
    expect(L.state.rtGrid).toBe(false);
    L.rtGridTog();
    L.renderVals().rt.choose("measure-area");
    expect(L.state).toMatchObject({ rtGrid: false, rtTool: { tool: "measure-area" } });
    L.rtGridTog();
    L.renderVals().rt.panel("filters");
    expect(L.state).toMatchObject({ rtGrid: false, rtPanel: "filters" });
    L.rtGridTog();
    expect(L.rtGridClose("map")).toBe(true);
    expect(L.state.rtGrid).toBe(false);
    expect(L.rtGridClose("map")).toBe(false);
  });

  it("never shows the grid in pin mode or above 600 px", () => {
    expect(ready({ rtPhone: true, rtGrid: true, pgPin: true }).renderVals().rt.grid).toBe(false);
    expect(ready({ rtPhone: false, rtGrid: true }).renderVals().rt).toMatchObject({ phone: false, grid: false });
  });

  const escOn = (L: Logic) => () => {
    const e = { key: "Escape", target: null, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    L.rtKey(e);
    return e.defaultPrevented;
  };

  it("backs out one step per Esc on the phone: the grid, the panel over the chip, the shape, the tool, the card, then the pinned board's own", () => {
    const L = ready({ rtPhone: true, rtGrid: true, rtTool: area, rtCard: { kind: "building", id: 1 }, rtPanel: "filters" });
    const cancel = vi.fn();
    L._rt = { drawCancel: cancel };
    L.pgFocusLater = vi.fn();
    const esc = escOn(L);
    expect(esc()).toBe(true);
    expect(L.state.rtGrid).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    // The panel stands over the tool's chip on the phone: it goes before the shape the chip would show.
    expect(esc()).toBe(true);
    expect(L.state.rtPanel).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
    expect(esc()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    // The engine's Cancel sends the reducer's escape, which drops the shape and keeps the tool (toolReducer): here the
    // fake engine sends nothing, so the state it leaves is set as it would be. The next Esc is the tool's step, through
    // the engine's Cancel again, and the card stays.
    L.setState({ rtTool: { tool: "measure-area", points: [], done: false, problem: null } });
    expect(esc()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(L.state.rtCard).toEqual({ kind: "building", id: 1 });
    // The second escape takes the reducer back to Select; then the card.
    L.setState({ rtTool: INITIAL_TOOL_STATE });
    expect(esc()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(L.state.rtCard).toBeNull();
    // Nothing of the rail's left: pin mode and full screen keep their pinned Esc.
    expect(esc()).toBe(false);
  });

  it("keeps the order above 600 px: the shape, the tool, the card, then the panel", () => {
    const L = ready({ rtPhone: false, rtTool: area, rtCard: { kind: "building", id: 1 }, rtPanel: "filters" });
    const cancel = vi.fn();
    L._rt = { drawCancel: cancel };
    L.pgFocusLater = vi.fn();
    const esc = escOn(L);
    expect(esc()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(L.state.rtPanel).toBe("filters");
    L.setState({ rtTool: INITIAL_TOOL_STATE });
    expect(esc()).toBe(true);
    expect(L.state.rtCard).toBeNull();
    expect(esc()).toBe(true);
    expect(L.state.rtPanel).toBeNull();
    expect(esc()).toBe(false);
  });

  it("leaves Esc to pin mode first while pin mode hides the phone's tools", () => {
    const L = ready({ rtPhone: true, pgPin: true, rtTool: area });
    const cancel = vi.fn();
    L._rt = { drawCancel: cancel };
    expect(escOn(L)()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("enters the pinned full screen when a tool, a panel or a card is chosen on the phone, and leaves it when the last closes", () => {
    const L = ready({ rtPhone: true });
    L.renderVals().rt.choose("measure-area");
    expect(L.state).toMatchObject({ pgFull: true, rtAutoFull: true, rtTool: { tool: "measure-area" } });
    expect(L.renderVals().pgWrapCls).toContain(" is-full");
    // A panel opened over the tool keeps it; closing the panel leaves the tool, so full screen stays.
    L.renderVals().rt.panel("filters");
    L.rtRoom();
    expect(L.state).toMatchObject({ pgFull: true, rtPanel: "filters" });
    L.renderVals().rt.panel("filters");
    L.rtRoom();
    expect(L.state.pgFull).toBe(true);
    // Back to Select (the tool chosen again): nothing needs the room, so full screen is left.
    L.renderVals().rt.choose("measure-area");
    L.rtRoom();
    expect(L.state).toMatchObject({ pgFull: false, rtAutoFull: false, rtTool: { tool: "select" } });
    // A card does the same.
    L.rtOpenCard(0, [-96.75, 43.55]);
    expect(L.state).toMatchObject({ pgFull: true, rtAutoFull: true });
    L.state.rtCard = null;
    L.rtRoom();
    expect(L.state.pgFull).toBe(false);
  });

  it("keeps a full screen it did not enter, keeps the tool when full screen is left by hand, and never enters above 600 px", () => {
    const own = ready({ rtPhone: true, pgFull: true });
    own.renderVals().rt.choose("measure-distance");
    expect(own.state).toMatchObject({ pgFull: true, rtAutoFull: false });
    own.renderVals().rt.choose("measure-distance");
    own.rtRoom();
    expect(own.state.pgFull).toBe(true);
    const byHand = ready({ rtPhone: true });
    byHand.renderVals().rt.choose("measure-distance");
    byHand.setState({ pgFull: false });
    byHand.rtRoom();
    expect(byHand.state).toMatchObject({ pgFull: false, rtAutoFull: false, rtTool: { tool: "measure-distance" } });
    const wide = ready({ rtPhone: false });
    wide.renderVals().rt.choose("measure-distance");
    wide.renderVals().rt.panel("filters");
    expect(wide.state.pgFull).toBe(false);
    // Pin mode keeps the full screen it opened in.
    const pin = ready({ rtPhone: true });
    pin.renderVals().rt.choose("measure-distance");
    pin.setState({ pgPin: true, rtTool: INITIAL_TOOL_STATE });
    pin.rtRoom();
    expect(pin.state.pgFull).toBe(true);
    pin.setState({ pgPin: false });
    pin.rtRoom();
    expect(pin.state.pgFull).toBe(false);
  });

  it("keeps a full screen the tool grid opened while the grid is open, and leaves it when the grid closes with nothing chosen", () => {
    const L = ready({ rtPhone: true, rtGrid: true, pgFull: true, rtAutoFull: true });
    L.rtRoom();
    expect(L.state.pgFull).toBe(true);
    L.rtGridClose("map");
    L.rtRoom();
    expect(L.state).toMatchObject({ pgFull: false, rtAutoFull: false, rtGrid: false });
    // A tool chosen in it keeps the room.
    const T = ready({ rtPhone: true, rtGrid: true, pgFull: true, rtAutoFull: true });
    T.renderVals().rt.choose("measure-area");
    T.rtRoom();
    expect(T.state).toMatchObject({ pgFull: true, rtGrid: false, rtTool: { tool: "measure-area" } });
  });

  it("shows one sheet at a time on the phone: a tool's chip closes a panel, a card closes a panel, a panel closes a card", () => {
    const L = ready({ rtPhone: true, rtPanel: "filters" });
    L.renderVals().rt.choose("lasso");
    expect(L.state.rtPanel).toBeNull();
    L.renderVals().rt.choose("lasso");
    L.renderVals().rt.panel("heatmap");
    L.rtOpenCard(0, [-96.75, 43.55]);
    expect(L.state).toMatchObject({ rtPanel: null, rtCard: { kind: "building", id: 0 } });
    L.renderVals().rt.panel("filters");
    expect(L.state).toMatchObject({ rtPanel: "filters", rtCard: null });
    // Above 600 px the panel and the card stay together, as built.
    const wide = ready({ rtPhone: false, rtPanel: "filters" });
    wide.rtOpenCard(0, [-96.75, 43.55]);
    expect(wide.state).toMatchObject({ rtPanel: "filters", rtCard: { kind: "building", id: 0 } });
  });

  it("opens a note pin within a finger's reach on a coarse pointer, and within 14 px with a mouse", () => {
    const L = ready({ rtPins: [{ at: [-96.75, 43.55], note: "Back gutter" }] });
    L._rt = { project: () => ({ x: 100, y: 100 }) };
    expect(L.rtPinAt({ x: 112, y: 100 })).toBe(0);
    expect(L.rtPinAt({ x: 120, y: 100 })).toBe(-1);
    L._rtCoarse = true;
    expect(L.rtPinAt({ x: 120, y: 100 })).toBe(0);
    expect(L.rtPinAt({ x: 100, y: 129 })).toBe(0);
    expect(L.rtPinAt({ x: 100, y: 131 })).toBe(-1);
  });

  it("says to tap the lasso's corners, with no keys footnote, when the map was started for a finger", () => {
    const lasso = { tool: "lasso", points: [], done: false, problem: null };
    const L = ready({ rtTool: lasso });
    expect(L.renderVals().rt.model.options).toMatchObject({ hint: TOOL_WORDS.lasso.hint, footnote: "Double-tap or Enter finishes. Esc drops the shape, then the tool." });
    L._rtCoarse = true;
    expect(L.renderVals().rt.model.options).toMatchObject({ hint: LASSO_TAP_HINT, footnote: null });
    // The pointer that last pressed the map with the lasso (the engine's onLassoInput): a pen on the phone drags.
    L.setState({ rtLassoIn: "drag-or-taps" });
    expect(L.renderVals().rt.model.options).toMatchObject({ hint: TOOL_WORDS.lasso.hint, footnote: null });
    // A finger on a touchscreen laptop: the tap hint, with the keys footnote (it has a keyboard).
    L._rtCoarse = false;
    L.setState({ rtLassoIn: "taps" });
    expect(L.renderVals().rt.model.options).toMatchObject({ hint: LASSO_TAP_HINT, footnote: "Double-tap or Enter finishes. Esc drops the shape, then the tool." });
  });
  /** A fake element with a rectangle, classes and children: enough of the DOM for the phone's rectangles and focus. */
  function el(cls: string, r: [number, number, number, number] | null, kids: Logic[] = []): Logic {
    const [left, top, right, bottom] = r ?? [0, 0, 0, 0];
    const e: Logic = {
      className: cls,
      children: kids,
      isConnected: true,
      classList: { contains: (c: string) => cls.split(" ").includes(c) },
      getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }),
      getClientRects: () => (r ? [1] : []),
      contains: (x: Logic) => x === e || kids.some((k) => k === x || k.contains?.(x)),
      focus: vi.fn(),
    };
    return e;
  }

  it("keeps marks clear of the band, the Tools button and the credit lines on the phone, and names the rest of the stack cover (MT5's check)", () => {
    const L = ready({ rtPhone: true });
    const cluster = el("kit-mtools", [8, -40, 300, -4]), credits = el("maplibregl-ctrl-bottom-right", [0, 654, 374, 690]);
    const toolsBtn = el("rt-toolsbtn", [8, 600, 56, 648]), rail = el("rt-rail", null, [el("rt-tools", null)]);
    const side = el("rt-side", [62, 550, 366, 648]), right = el("rt-right", [62, 410, 366, 544]), cap = el("kit-mcap rt-cap", [62, 520, 366, 546]);
    const ui: Logic = { ...el("rt-ui", [0, 0, 374, 690], [toolsBtn, rail, side, right, cap]), querySelector: (q: string) => (q === ".rt-tools" ? rail.children[0] : null) };
    const map = { ...el("rt-map", [0, 0, 374, 690]), querySelector: (q: string) => (q === ".maplibregl-ctrl-bottom-right" ? credits : null) };
    (RT.packs as unknown as Logic).hosts = { mapHost: map, uiHost: ui };
    L.kitMapEl = () => ({ querySelector: (q: string) => (q === ".kit-mtools" ? cluster : null) });
    const box = (e: Logic) => { const q = e.getBoundingClientRect(); return { left: q.left, top: q.top, right: q.right, bottom: q.bottom }; };
    // A mark is moved at most its width on the phone (MARK_MOVE_RADII), and shows only whole (P3).
    expect(L.rtClearRects()).toEqual({ rects: [cluster, credits, toolsBtn].map(box), cover: [side, right, cap].map(box), moveRadii: MARK_MOVE_RADII, wholeOnly: true });
    // The open grid is cover too, never a control to move round.
    const open = el("rt-rail rt-open", [62, 470, 366, 588], [el("rt-tools", [68, 476, 360, 582])]);
    ui.children = [toolsBtn, open, cap];
    expect(L.rtClearRects().cover).toEqual([open, cap].map(box));
    expect(L.rtClearRects().rects).toHaveLength(3);
    // Above 600 px: the cluster, the rail and the credit lines, as built, no cover, and the rail's cap (RAIL_MOVE_RADII,
    // which keeps every mark K11 moved clear of one control where it was); with a mouse, marks near the box's edge stay
    // as K11 had them, and on a coarse pointer (a tablet) they show only whole.
    L.setState({ rtPhone: false });
    rail.children[0] = el("rt-tools", [8, 52, 44, 336]);
    expect(L.rtClearRects()).toEqual({ rects: [cluster, rail.children[0], credits].map(box), cover: [], moveRadii: RAIL_MOVE_RADII, wholeOnly: false });
    L._rtCoarse = true;
    expect(L.rtClearRects().wholeOnly).toBe(true);
    L._rtCoarse = false;
    // The engine gets both (rtSync).
    const setKeepClear = vi.fn();
    L._rt = { setKeepClear, setAerial() {}, setLayers() {}, setOutlook() {}, setStormDay() {}, setTool() {}, setSideLengths() {}, setCurrent() {}, setOpen() {}, setCreditsInUse() {}, map: () => null };
    L.setState({ rtPhone: true });
    ui.children = [toolsBtn, rail, side, right, cap];
    L.rtSync();
    expect(setKeepClear).toHaveBeenLastCalledWith([cluster, credits, toolsBtn].map(box), { cover: [side, right, cap].map(box), moveRadii: MARK_MOVE_RADII, wholeOnly: true });
    L.setState({ rtPhone: false });
    L.rtSync();
    expect(setKeepClear).toHaveBeenLastCalledWith([cluster, rail.children[0], credits].map(box), { cover: [], moveRadii: RAIL_MOVE_RADII, wholeOnly: false });
  });

  /** The board with its setState callbacks run, as the host runs them after each render. */
  function hosted(patch: Logic = {}) {
    const L = ready(patch);
    const set = L.setState.bind(L);
    L.setState = (p: Logic, cb?: () => void) => {
      set(p);
      cb?.();
    };
    return L;
  }

  it("gives the focus to the Tools button when the grid closes from a map press with the focus in it (MT5's check)", () => {
    const L = hosted({ rtPhone: true, rtGrid: true });
    const cell = el("kit-mbtn rt-btn", [70, 480, 120, 530]);
    const grid = { ...el("rt-rail rt-open", [62, 470, 366, 588], [el("rt-tools", [68, 476, 360, 582], [cell])]), id: "rt-toolgrid" };
    const toolsBtn = el("rt-toolsbtn", [8, 600, 56, 648]);
    const ui = { ...el("rt-ui", [0, 0, 374, 690], [toolsBtn, grid]), querySelector: (q: string) => (q === "#rt-toolgrid" ? grid : null), querySelectorAll: (q: string) => (q === ".rt-toolsbtn" ? [toolsBtn] : []) };
    (RT.packs as unknown as Logic).hosts = { mapHost: el("rt-map", [0, 0, 374, 690]), uiHost: ui };
    const doc = { activeElement: cell as Logic, body: {} };
    vi.stubGlobal("document", doc);
    // A finger's pan: no mouse event follows, so the focus would stay on the hidden cell and fall to the page.
    expect(L.rtGridClose("map")).toBe(true);
    expect(toolsBtn.focus).toHaveBeenCalledWith({ preventScroll: true });
    // With the focus elsewhere (the map box), a map press leaves it there.
    L.setState({ rtGrid: true });
    doc.activeElement = { isConnected: true };
    toolsBtn.focus.mockClear();
    L.rtGridClose("map");
    expect(toolsBtn.focus).not.toHaveBeenCalled();
  });

  it("moves the focus to the map box when pin mode starts with it on a control that pin mode hides, after the pinned move (MT5's check)", () => {
    vi.useFakeTimers();
    try {
      const L = ready({ rtPhone: true });
      const cancel = el("kit-act", [70, 600, 140, 644]);
      const ui = el("rt-ui", [0, 0, 374, 690], [el("rt-side", [62, 550, 366, 648], [cancel])]);
      (RT.packs as unknown as Logic).hosts = { mapHost: el("rt-map", [0, 0, 374, 690]), uiHost: ui };
      const box = el("kit-mbox", [0, 0, 390, 700]);
      L.kitMapEl = () => box;
      const body = {};
      const doc = { activeElement: cancel as Logic, body };
      vi.stubGlobal("document", doc);
      L.rtPinFocus();
      // Pin mode hid the chip: the focus fell to the page, and the pinned move found nothing to take it.
      doc.activeElement = body;
      vi.runAllTimers();
      expect(box.focus).toHaveBeenCalledWith({ preventScroll: true });
      // The pinned move took it to the pin overlay: it stays there.
      box.focus.mockClear();
      doc.activeElement = cancel;
      L.rtPinFocus();
      doc.activeElement = el("pg-pinlay", [0, 0, 390, 700]);
      vi.runAllTimers();
      expect(box.focus).not.toHaveBeenCalled();
      // Focus outside the rail's layer (the New lead button): nothing to do.
      doc.activeElement = el("pg-newlead", [0, 0, 80, 44]);
      L.rtPinFocus();
      doc.activeElement = body;
      vi.runAllTimers();
      expect(box.focus).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("follows a change of the primary pointer: the engine, the note pins and the words (MT5's check)", () => {
    const lasso = { tool: "lasso", points: [], done: false, problem: null };
    const L = ready({ rtTool: lasso });
    const setCoarse = vi.fn(), setPaintProperty = vi.fn();
    L._rt = { setCoarse, map: () => ({ getLayer: (id: string) => (id === "rt-note-pins" ? {} : undefined), setPaintProperty }) };
    expect(L.renderVals().rt.model.options.hint).toBe(TOOL_WORDS.lasso.hint);
    L.rtCoarseSet(true);
    expect(setCoarse).toHaveBeenCalledWith(true);
    expect(setPaintProperty).toHaveBeenCalledWith("rt-note-pins", "circle-radius", 10);
    expect(L.state.rtCoarse).toBe(true);
    expect(L.renderVals().rt.model.options).toMatchObject({ hint: LASSO_TAP_HINT, footnote: null });
    L._rt = { setCoarse, map: () => null };
    L.rtCoarseSet(false);
    expect(setCoarse).toHaveBeenLastCalledWith(false);
    expect(L.renderVals().rt.model.options.hint).toBe(TOOL_WORDS.lasso.hint);
  });

  it("listens to its media queries with the older addListener where addEventListener is missing", () => {
    const fn = () => {};
    const modern = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal("window", { matchMedia: () => modern });
    onMedia(PHONE, fn)();
    expect(modern.addEventListener).toHaveBeenCalledWith("change", fn);
    expect(modern.removeEventListener).toHaveBeenCalledWith("change", fn);
    const old = { matches: false, addListener: vi.fn(), removeListener: vi.fn() };
    vi.stubGlobal("window", { matchMedia: () => old });
    onMedia("(pointer: coarse)", fn)();
    expect(old.addListener).toHaveBeenCalledWith(fn);
    expect(old.removeListener).toHaveBeenCalledWith(fn);
    vi.stubGlobal("window", {});
    expect(() => onMedia(PHONE, fn)()).not.toThrow();
  });

  it("removes every listener it adds, on the document, the window, both media queries and both hosts", () => {
    const L = ready();
    L.rtStart = vi.fn();
    L.kitMapEl = () => null;
    const target = () => {
      const on = new Map<string, unknown>();
      return {
        on,
        addEventListener: vi.fn((t: string, f: unknown, c?: unknown) => on.set(`${t}:${Boolean(c)}`, f)),
        removeEventListener: vi.fn((t: string, f: unknown, c?: unknown) => {
          if (on.get(`${t}:${Boolean(c)}`) === f) on.delete(`${t}:${Boolean(c)}`);
        }),
      };
    };
    const doc = target(), win = target(), phoneQ = target(), coarseQ = target(), mapHost = target(), uiHost = target();
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { ...win, matchMedia: (q: string) => ({ matches: false, ...(q === PHONE ? phoneQ : coarseQ) }) });
    (RT.packs as unknown as Logic).hosts = { mapHost, uiHost };
    L.componentDidMount();
    // The rail's keys on the document and the window's resize (the pinned shell adds its own beside them).
    expect(doc.on.get("keydown:true")).toBe(L._rtKey);
    expect(win.on.get("resize:false")).toBe(L._rtResize);
    expect(phoneQ.on.size).toBe(1);
    expect(coarseQ.on.size).toBe(1);
    expect([...mapHost.on.keys()].sort()).toEqual(["pointerdown:true", "pointerup:true"]);
    expect([...uiHost.on.keys()].sort()).toEqual(["click:true", "mousedown:true", "mouseup:true", "pointerdown:true"]);
    L.componentWillUnmount();
    for (const t of [doc, win, phoneQ, coarseQ, mapHost, uiHost]) expect(t.on.size).toBe(0);
  });
});
