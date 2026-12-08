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
import { decodeBuildings, encodeBuildings } from "../../app/map/pack";
import { coordWords, keyOnButtonInMap, liveLegend, NO_DNK_HERE, noneInView, OPP_PIN_LINE, panelSource, PIN_KEY_NOTE, pinStepOf, placeRole, placementWords, STORM_SOURCE, withPartGSources } from "../../draft/live-maps";
import { PEOPLE, story } from "../../fixtures/canvas/registry";
import { OPEN_ZOOM } from "../../app/map/zoom-bands";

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

  it("keeps the pinned Layers rows and adds the two of the decision 2 line, off at first, and the storm opportunity leads, on", () => {
    const { v } = ready();
    expect(v.pgLayers.map((r: { label: string }) => r.label)).toEqual(["Building dots", "My properties", "Canvass status colors", "Storm reports", "Radar estimates", "Weather service warnings", "Storm outlook", "Storm opportunity leads"]);
    expect(v.pgLayers.slice(5).map((r: { on: string }) => r.on)).toEqual(["false", "false", "true"]);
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
    // Adversarial check L3 (2026-11-29): an open card on the desktop is cover (pins and marks under it stay hidden at
    // their points); the notes alone are not.
    const card = el("rt-card rt-jcard", [1100, 48, 1380, 400]);
    const deskRight: Logic = { ...el("rt-right", [1100, 48, 1380, 420], [card]), querySelector: (q: string) => (q === ":scope > .rt-card" ? card : null) };
    const baseQ = ui.querySelector;
    ui.querySelector = (q: string) => (q === ":scope > .rt-right" ? deskRight : baseQ(q));
    expect(L.rtClearRects().cover).toEqual([box(deskRight)]);
    deskRight.querySelector = () => null;
    expect(L.rtClearRects().cover).toEqual([]);
    ui.querySelector = baseQ;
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

// Job pins by pipeline step, storm opportunity leads and the lead sources (Carson, 2026-11-29, decision register part G),
// on synthetic packed jobs and a synthetic index: no real address or building is used.

describe("job pins and storm opportunity leads (part G)", () => {
  // Synthetic: two sample job numbers placed on synthetic index points; one exact, one approximate.
  const JOBS_FILE = {
    jobs: [
      { id: "P-1043", step: "quote", at: [-96.75, 43.53], approximate: false, building: 0, how: "census", matched: "SYNTHETIC", snapM: 5, note: null },
      { id: "P-1033", step: "paid", at: [-96.73, 43.55], approximate: true, building: 1, how: "side", matched: null, snapM: null, note: "a building in the west of the city, chosen by the job number" },
    ],
    notPinned: [],
  };
  // Point 0 sits by the 1 in hail report h1 (an open job's house); 1 by the 61 mph wind w1 (an approximate pin, so not
  // the job's house); 2 is 400 m from h1; 3 is far from every report and outside the radar grid.
  const INDEX = decodeBuildings(encodeBuildings([[-96.75, 43.53], [-96.73, 43.55], [-96.75, 43.5336], [-96.6, 43.4]]));
  function live(patch: Logic = {}) {
    const L = board();
    (RT.packs as unknown as Logic).jobs = JOBS_FILE;
    L._rtIndex = INDEX;
    L._rt = { zoom: () => 15, easeTo() {}, setPins() {}, setOpportunities() {}, setLayers() {}, setKeepClear() {}, setAerial() {}, setOutlook() {}, setStormDay() {}, setTool() {}, setSideLengths() {}, setCurrent() {}, setOpen() {}, setCreditsInUse() {}, map: () => null };
    L.setState({ rtMode: "ready", rtView: VIEW, pgTab: "storms", pgDay: "2025-07-09", ...patch });
    return L;
  }

  it("pins each packed job with the step the board holds now, so a moved step recolours its pin", () => {
    const L = live();
    expect(L.rtPinsView(L.state).map((p: Logic) => [p.id, p.step, p.digits, p.approximate])).toEqual([["P-1043", "quote", "1043", false], ["P-1033", "paid", "1033", true]]);
    expect(L.rtPinsView(L.state)[1].label).toBe("P-1033, Paid, 708 W Meadowlark St. Approximate place: address not found on the map. Open its card");
    L.setState({ kitStepOf: { "P-1043": "proposal" } });
    expect(L.rtPinsView(L.state)[0].step).toBe("proposal");
    L.setState({ kitRetired: { "P-1043": "“No response”" }, kitStepOf: {} });
    expect(L.rtPinsView(L.state)[0].step).toBe("lost-dead");
  });

  it("shows the pins as the pinned pins show: My properties on and Maps access", () => {
    const L = live();
    expect(L.rtPinsOn()).toBe(true);
    L.setState({ pgLay: Object.assign({}, L.state.pgLay, { props: false }) });
    expect(L.rtPinsOn()).toBe(false);
  });

  it("opens a pin's card in the map box with its step, place, accountable person and the way to the job, never an amount", () => {
    const L = live();
    L.rtOpenPin("P-1033");
    expect(L.state.rtCard).toEqual({ kind: "job", id: "P-1033" });
    const c = L.renderVals().rt.card;
    expect(c).toMatchObject({ kind: "job", title: "P-1033 · Paid", approximate: true, step: "paid" });
    expect(c.lines).toEqual(["708 W Meadowlark St", "Approximate place: address not found on the map.", "Where the pin is: a building in the west of the city, chosen by the job number.", "Accountable: Carson DeYoung · Next: Follow-up call Dec 3"]);
    expect(c.lines.join(" ")).not.toMatch(/\$/);
    expect(c.href).toBe(L.shJobHref("P-1033"));
    expect(placementWords({ approximate: false, how: "census", snapM: 4.6, building: 3 })).toEqual(["Placed by the U.S. Census Bureau's match of the address, on the nearest building of the public index (5 m away)."]);
  });

  // Adversarial check L1 (2026-11-29): a pin on the street at its address, no index building taken as the job's.
  it("says when an exact pin is on the street at its address with no building matched", () => {
    expect(placementWords({ approximate: false, how: "census", snapM: null, building: null, note: "the nearest buildings of the index are 25 m and 36 m away, too close together to tell which is the job's" })).toEqual([
      "Placed by the U.S. Census Bureau's match of the address, on the street at the address; the building is not matched.",
      "Why: the nearest buildings of the index are 25 m and 36 m away, too close together to tell which is the job's.",
    ]);
    expect(placementWords({ approximate: false, how: "nominatim", snapM: null, building: null, note: null })).toEqual(["Placed by OpenStreetMap's match of the address (Nominatim), on the street at the address; the building is not matched."]);
  });

  it("makes the day's storm opportunity leads by the rule, leaving out the open job's house with a note on its card", () => {
    const L = live();
    const d = L.rtOpps(L.rtChosen()[0]);
    // 0 is P-1043's house (an open job): left out. 1 is an approximate pin's spot, not the job's house: a row.
    expect(d.rows.map((o: Logic) => o.building).sort()).toEqual([1, 2]);
    expect(d.leftOut.openJob).toEqual([expect.objectContaining({ building: 0, jobs: ["P-1043"] })]);
    // Computing again gives the same rows (kept while the jobs on the buildings stay the same).
    expect(L.rtOpps(L.rtChosen()[0])).toBe(d);
    L.rtOpenPin("P-1043");
    const c = L.renderVals().rt.card;
    expect(c.notes[0]).toBe("Storm on Wed Jul 9, 2025 near here: a hail report of 1.00 in placed less than 0.1 km away. Not an opportunity lead: this house has an open job.");
    expect(c.notes.at(-1)).toBe("A reason to look, not proof that any roof was damaged.");
  });

  it("lists the day's opportunity leads with the reason and distance, and File as a lead for a person who may create leads", () => {
    const v = live().renderVals();
    const o = v.rtStorm.opp;
    expect(o.what).toMatch(/^An opportunity for a lead, not a lead yet\./);
    expect(o.caution).toBe("A reason to look, not proof that any roof was damaged.");
    const day = o.days[0];
    expect(day.label).toBe("Wed Jul 9, 2025");
    expect(day.count).toMatch(/^2 opportunity leads among the residential buildings/);
    // UX review 5: grouped by the report that made them, closed at first; "Show its buildings" opens a group.
    expect(day.groups.map((g: Logic) => [g.title, g.open])).toEqual([
      ["Hail report of 1.00 in, Synthetic 1, Thu Jul 10, 12:42 am: 1 building within 1 km", false],
      ["Wind report of 61 mph, Synthetic 3, Thu Jul 10, 12:44 am: 1 building within 1 km", false],
    ]);
    const L0 = live();
    L0.renderVals().rtStorm.opp.days[0].groups[1].toggle();
    const opened = L0.renderVals().rtStorm.opp.days[0].groups[1];
    expect(opened.open).toBe(true);
    expect(opened.rows[0]).toMatchObject({ title: coordWords([-96.73, 43.55]), line: "Near a wind report of 61 mph: placed less than 0.1 km away", near: "" });
    expect(typeof opened.rows[0].file).toBe("function");
    expect(day.notes).toContain("Left out: 1 building with an open job (P-1043). A storm-day note is on the job instead.");
    expect(day.notes).toContain(NO_DNK_HERE);
    // Unknown is not zero: the size-unknown hail and the unknown-speed wind are named, never used.
    expect(day.notes.some((t: string) => /^1 hail report of unknown size \(Hail report, size unknown, Synthetic 2/.test(t))).toBe(true);
    expect(day.notes.some((t: string) => /^1 wind report of unknown speed/.test(t))).toBe(true);
    // Sales files them and is not told of Do not knock.
    const sales = live({ shWho: "sales-gabe" });
    sales.renderVals().rtStorm.opp.days[0].groups[0].toggle();
    const sv = sales.renderVals().rtStorm.opp.days[0];
    expect(typeof sv.groups[0].rows[0].file).toBe("function");
    expect(sv.notes).not.toContain(NO_DNK_HERE);
    // UX review 15: the General contractor's map has no opportunity leads (lead generation is not his work; A14).
    const gcL = live({ shWho: "gc" });
    expect(gcL.renderVals().rtStorm.opp).toBeNull();
    expect(gcL.rtOppOn()).toBe(false);
    expect(gcL.renderVals().pgLayers.map((r: Logic) => r.label)).not.toContain("Storm opportunity leads");
  });

  // UX review 5 and 8: the list follows the map when asked, and a day whose leads are all off screen says so.
  it("keeps only the leads in the map view when asked, and says when none of a day's is in it", () => {
    const L = live();
    let o = L.renderVals().rtStorm.opp;
    expect(o.days[0].none).toBe("");
    expect(typeof o.days[0].showAll).toBe("function");
    expect(o.days[0].showAllLabel).toBe("Show all 2 on the map");
    L.setState({ rtView: Object.assign({}, VIEW, { bounds: { west: -96.62, south: 43.39, east: -96.58, north: 43.41 } }) });
    o = L.renderVals().rtStorm.opp;
    expect(o.days[0].none).toBe(noneInView(2));
    expect(L.renderVals().pgIndexLine).toContain("None of Jul 9, 2025's 2 storm opportunity leads is in the map view.");
    o.inViewTog();
    o = L.renderVals().rtStorm.opp;
    expect(o.inView).toBe(true);
    expect(o.days[0].groups.map((g: Logic) => g.inView)).toEqual(["0 in the map view", "0 in the map view"]);
  });

  it("files an opportunity as a full Lead through the pinned New lead sheet, with the source Storm opportunity and the storm day", () => {
    const L = live();
    const opened: Logic[] = [];
    L.kitOpen = (id: string, _t: unknown, _a: unknown, s: Logic) => opened.push({ id, ...s });
    L.rtOppFile({ key: "2025-07-09:2", day: "2025-07-09", building: 2, at: [-96.75, 43.5336] }, null);
    expect(opened).toEqual([{ id: "P-15", kitLeadPrefill: { pin: true, pinText: "Storm opportunity, building at 43.5336 N, 96.7500 W. Address not known yet: add it to the lead once you know it", building: 2, source: STORM_SOURCE, stormDay: "Wed Jul 9, 2025", pinFt: 0, opp: "2025-07-09:2" } }]);
    expect(STORM_SOURCE).toBe("Storm opportunity");
    // D11 (Carson, 2026-11-30): a storm opportunity counts like a lead found canvassing; the pinned role rule says who it is from.
    L.setState({ kitLeadPrefill: opened[0]!.kitLeadPrefill });
    const v = L.renderVals();
    expect(v.kitL).toMatchObject({ leadFrom: "Lead from: company lead.", pinDist: OPP_PIN_LINE });
  });

  it("D11: a Sales person's filed storm opportunity is found by you (COM-4), anyone else's a company lead (COM-3)", () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } });
    vi.useFakeTimers();
    try {
      for (const [who, text, from] of [["sales-gabe", "Lead from: found by you. The Owner or an Admin can change this.", "rep"], ["owner", "Lead from: company lead.", "company"]] as const) {
        const L = live({ shWho: who });
        L.kitOpen = () => {};
        L.setState({ kitLeadPrefill: { pin: true, pinText: "Storm opportunity, building at 43.5336 N, 96.7500 W", building: 2, source: STORM_SOURCE, stormDay: "Wed Jul 9, 2025", pinFt: 0, opp: "2025-07-09:2" } });
        expect(L.renderVals().kitL.leadFrom, who).toBe(text);
        L.setState({ kitF: Object.assign(L.kitBlank(), L.kitSsDefaults("P-15", L.state, PEOPLE[who === "owner" ? "carson" : "gabe"]), { place: { kind: "pin", text: "Pin" }, source: STORM_SOURCE, next: "Call", due: "Mon", pinFt: 0 }) });
        L.renderVals().kitLCreate();
        vi.advanceTimersByTime(1500);
        const made = Object.entries((story as unknown as () => Logic)()).filter(([k]) => /^lead\.P-/.test(k)).map(([, r]) => r as Logic);
        expect(made.at(-1)?.leadFrom, who).toBe(from);
      }
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  // Code review 9: the pinned sheet keeps `prefill.building || null`, so building 0 was lost and got no pin.
  it("keeps building 0 on a lead filed from an opportunity", () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } });
    try {
      const L = live();
      L.kitOpen = () => {};
      L.rtOppFile({ key: "2025-07-09:0", day: "2025-07-09", building: 0, at: [-96.75, 43.53] }, null);
      story("lead.P-9101", { addr: null, where: "Storm opportunity", building: null, step: "leads" });
      L.pgLeadFiled("P-9101", { addr: null, where: "Storm opportunity", building: null, step: "leads" });
      expect((story as unknown as () => Logic)()["lead.P-9101"].building).toBe(0);
      expect(L.rtPinJobs().find((p: Logic) => p.id === "P-9101")).toMatchObject({ building: 0, filed: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Code review 4: a lost lead's house read as a past customer's. Adversarial check M1 (2026-11-29): the pin's step is
  // the step the board holds (kitStepNow: Lost & Dead for every retired job, as the pinned retire sheet says); the
  // reason only says what the job makes of its house (a Completed job's is a past customer's).
  it("pins a retired job in Lost & Dead, as the board shows it, and calls only a customer's house a past customer's", () => {
    expect(pinStepOf({ retired: "“Completed”", now: "lost-dead", base: "paid" })).toEqual({ step: "lost-dead", role: "past" });
    expect(pinStepOf({ retired: "“Completed: roof done”", now: "lost-dead", base: "install" })).toEqual({ step: "lost-dead", role: "past" });
    expect(pinStepOf({ retired: "“Duplicate”", now: "lost-dead", base: "quote" })).toEqual({ step: "lost-dead", role: "none" });
    expect(pinStepOf({ retired: "“No response”", now: "lost-dead", base: "quote" })).toEqual({ step: "lost-dead", role: "none" });
    expect(pinStepOf({ moved: "proposal", retired: "“No response”", now: "proposal", base: "quote" })).toEqual({ step: "proposal", role: "open" });
    expect(pinStepOf({ now: "paid", base: "quote" })).toEqual({ step: "paid", role: "past" });
    expect(placeRole({ step: "lost-dead", role: "none" })).toBe("none");
    expect(placeRole({ step: "lost-dead", role: "past" })).toBe("past");
    expect(placeRole({ step: "paid" })).toBe("past");
    expect(placeRole({ step: "quote" })).toBe("open");
    const L = live();
    // The pin shows the step the board holds, for every reason.
    for (const why of ["“Duplicate”", "“Completed”", "“Not interested”"]) {
      L.setState({ kitRetired: { "P-1043": why } });
      const p = L.rtPinsView(L.state).find((x: Logic) => x.id === "P-1043");
      expect(p?.step, why).toBe(L.kitStepNow("P-1043"));
      expect(p?.step, why).toBe("lost-dead");
    }
    L.setState({ kitRetired: { "P-1043": "“Duplicate”" } });
    // P-1043's house (building 0) is no longer an open job's: it makes a row.
    expect(L.rtOpps(L.rtChosen()[0]).rows.map((o: Logic) => o.building).sort()).toEqual([0, 1, 2]);
    L.setState({ kitRetired: { "P-1043": "“Not interested”" } });
    const row0 = L.rtOpps(L.rtChosen()[0]).rows.find((o: Logic) => o.building === 0);
    expect(row0.pastJobs).toBeUndefined();
    L.setState({ kitRetired: { "P-1043": "“Completed”" } });
    expect(L.rtOpps(L.rtChosen()[0]).rows.find((o: Logic) => o.building === 0).pastJobs).toEqual(["P-1043"]);
  });

  // Code review 8, UX review 4: Enter or Space on a focused pin zoomed the map; the map's keys took every key.
  it("leaves a key on a button inside the map to the button", () => {
    const btn = { closest: (s: string) => (s === "button" ? btn : null) };
    const map = { closest: () => null };
    expect(keyOnButtonInMap({ target: btn, currentTarget: map })).toBe(true);
    expect(keyOnButtonInMap({ target: map, currentTarget: map })).toBe(false);
    const L = live();
    let zoomed = 0;
    L._rt = Object.assign({}, L._rt, { easeToBand: () => zoomed++, pointsInView: () => [] });
    let prevented = 0;
    L.rtMapKey({ key: "Enter", target: btn, currentTarget: map, defaultPrevented: false, preventDefault: () => prevented++ });
    expect([zoomed, prevented]).toEqual([0, 0]);
  });

  // UX review 3: the panel said "City address match" and the list said nothing of an approximate pin.
  it("says where each saved property's pin came from in the list and the panel, in the pin's own words", () => {
    expect(panelSource({ approximate: true, how: "side", note: "a building in the west of the city, chosen by the job number" })).toBe("Approximate place: address not found on the map (a building in the west of the city, chosen by the job number)");
    expect(panelSource({ approximate: false, how: "census", snapM: 4.6, building: 3 })).toBe("U.S. Census Bureau address match, on the nearest building of the public index (5 m away)");
    expect(panelSource({ approximate: false, how: "census", snapM: null, building: null })).toBe("U.S. Census Bureau address match, on the street at the address; the building is not matched");
    const L = live();
    const props = L.pgProps();
    const p33 = props.find((x: Logic) => x.id === "P-1033"), p43 = props.find((x: Logic) => x.id === "P-1043");
    if (p33) expect(p33.draft).toBe(true);
    if (p43) expect(p43.draft).toBe(false);
  });

  // UX review 2: only the card said a pin was approximate; the line under the key now counts them.
  it("counts the approximate pins and the pins outside the view in the line under the key", () => {
    const L = live();
    const line = L.renderVals().pgIndexLine;
    expect(line).toContain("1 of 2 job pins are at an approximate place (address not found on the map).");
  });

  it("adds Ad, Word of mouth and Storm opportunity to the New lead sheet's sources, once each, beside their neighbours", () => {
    const pinned = ["", "Phone call", "Website form", "Referral", "Yard sign", "Repeat customer", "Neighbor of a Rooftec job", "City permit record", "Canvass", "Booking", "Other"].map((v) => ({ v, label: v }));
    const out = withPartGSources(pinned).map((o: { v: string }) => o.v);
    expect(out).toEqual(["", "Phone call", "Website form", "Ad", "Referral", "Word of mouth", "Yard sign", "Repeat customer", "Neighbor of a Rooftec job", "City permit record", "Canvass", "Storm opportunity", "Booking", "Other"]);
    expect(withPartGSources(withPartGSources(pinned))).toHaveLength(out.length);
  });

  // Adversarial check L7 (2026-11-29): Storm opportunity was offered on every New lead sheet, so a phone-call lead
  // could take it with no storm day. It is offered only on a sheet opened by File as a lead.
  it("offers Storm opportunity only on a sheet opened from a storm opportunity", () => {
    const pinned = ["", "Phone call", "Website form", "Referral", "Canvass", "Other"].map((v) => ({ v, label: v }));
    expect(withPartGSources(pinned, false).map((o: { v: string }) => o.v)).toEqual(["", "Phone call", "Website form", "Ad", "Referral", "Word of mouth", "Canvass", "Other"]);
    const L = live();
    L.setState({ kitLeadPrefill: { stormDay: "" } });
    let v = L.renderVals();
    expect(Array.isArray(v.kitL?.sources)).toBe(true);
    expect(v.kitL.sources.map((o: { v: string }) => o.v)).not.toContain(STORM_SOURCE);
    expect(v.kitL.sources.map((o: { v: string }) => o.v)).toContain("Word of mouth");
    L.setState({ kitLeadPrefill: { pin: true, source: STORM_SOURCE, stormDay: "Wed Jul 9, 2025", opp: "2025-07-09:2", building: 2 } });
    v = L.renderVals();
    expect(v.kitL.sources.map((o: { v: string }) => o.v)).toContain(STORM_SOURCE);
  });

  it("keeps an Interested door a door status: the pinned toast's 'Added to Opportunity Leads.' is not said", () => {
    const L = live();
    const said: string[] = [];
    const base = Object.getPrototypeOf(Object.getPrototypeOf(L));
    const keep = base.shToast;
    base.shToast = (m: string) => said.push(m);
    try {
      L.shToast("b-es-001: Interested recorded. Added to Opportunity Leads.");
      L.shToast("b-es-002: No answer recorded.");
    } finally {
      base.shToast = keep;
    }
    expect(said).toEqual(["b-es-001: Interested recorded.", "b-es-002: No answer recorded."]);
  });

  it("puts the pins' steps, the approximate ring and the opportunity mark in the Map key, before the door statuses", () => {
    const st = { pgLay: {}, shWho: "owner" };
    const radar = { geo: null, missingDays: [], unknownDays: [] };
    const key = liveLegend(st, [], [], true, radar, { steps: ["paid", "quote"], approx: true, opps: true });
    expect(key.slice(0, 7)).toEqual([
      { cls: "rt-stepk rt-stepk-quote", t: "Job in Quote" },
      { cls: "rt-stepk rt-stepk-paid", t: "Job in Paid" },
      { cls: "rt-stepk rt-stepk-approx", t: "Dashed ring with ≈: approximate place, address not found on the map" },
      // UX review 16, 17: one phrase ("not a lead yet"), and the S said to be Rooftec's, not a report.
      { cls: "rt-oppk", t: "Storm opportunity lead (blue S, made by Rooftec, not a report): a reason to look, not a lead yet" },
      // UX review 1 and 6: the zoomed-out ring dot and the blue number in the key.
      { cls: "rt-oppk rt-oppk-ring", t: "Blue ring dot: a storm opportunity lead, zoomed out" },
      { cls: "rt-oppk rt-oppk-num", t: "Blue number: storm opportunity leads here (the gray building counts step aside while they show)" },
      // UX review 9: colour is never the only sign.
      { cls: "rt-keynote", t: PIN_KEY_NOTE },
    ]);
    expect(key[7]).toEqual({ cls: "kit-dot kit-s0", t: "Not visited" });
  });
});

describe("the filled page (Carson, 2026-11-29, part G; the judged layout A, Proposed)", () => {
  function ready(patch: Logic = {}) {
    const L = board();
    L.setState({ rtMode: "ready", rtView: VIEW, rtPhone: false, rtRoomy: true, ...patch });
    return L;
  }
  /** A fake element: a rectangle, attributes, children with siblings, and the few DOM calls the board makes. */
  class Node {
    children: Node[] = [];
    parentNode: Node | null = null;
    attrs = new Map<string, string>();
    id = "";
    style: Record<string, string> = {};
    constructor(public cls: string, public r: [number, number, number, number] | null = null, public text = "") {}
    get className() { return this.cls; }
    get textContent(): string { return this.text + this.children.map((c): string => c.textContent).join(""); }
    get classList() { return { contains: (c: string) => this.cls.split(" ").includes(c) }; }
    get nextSibling(): Node | null { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) + 1] ?? null : null; }
    get previousSibling(): Node | null { const p = this.parentNode; return p ? p.children[p.children.indexOf(this) - 1] ?? null : null; }
    get lastChild(): Node | null { return this.children[this.children.length - 1] ?? null; }
    getAttribute(k: string) { return this.attrs.has(k) ? this.attrs.get(k)! : null; }
    setAttribute(k: string, v: string) { this.attrs.set(k, v); }
    getBoundingClientRect() { const [left, top, right, bottom] = this.r ?? [0, 0, 0, 0]; return { left, top, right, bottom, width: right - left, height: bottom - top }; }
    getClientRects() { return this.r ? [1] : []; }
    remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; }
    insertBefore(n: Node, ref: Node | null) { n.remove(); const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(n); else this.children.splice(i, 0, n); n.parentNode = this; return n; }
    appendChild(n: Node) { return this.insertBefore(n, null); }
    querySelector(q: string): Node | null {
      if (q === "button") return this.children.find((c) => c.cls === "button") ?? null;
      const m = /^:scope > \.([\w-]+)$/.exec(q);
      return m ? this.children.find((c) => c.classList.contains(m[1]!)) ?? null : null;
    }
  }
  const box = (n: Node) => { const q = n.getBoundingClientRect(); return { left: q.left - 186, top: q.top, right: q.right - 186, bottom: q.bottom }; };

  it("is on only for the live map above the phone layout, out of the pinned full screen", () => {
    const L = ready();
    expect(L.rtFillOn()).toBe(true);
    expect(L.rtFillOn({ ...L.state, rtPhone: true })).toBe(false);
    expect(L.rtFillOn({ ...L.state, pgFull: true })).toBe(false);
    expect(L.rtFillOn({ ...L.state, rtMode: "failed" })).toBe(false);
    expect(L.rtFillOn({ ...L.state, rtMode: "loading" })).toBe(true);
    // A window under 900 px (the shell's header wraps there): the page as built.
    expect(L.rtFillOn({ ...L.state, rtRoomy: false })).toBe(false);
  });

  it("keeps marks clear of the floating controls and hides them under the floating bars and panels (K11; judge.md)", () => {
    const L = ready();
    const map = Object.assign(new Node("rt-map", [186, 0, 1440, 900]), { querySelector: () => null });
    (RT.packs as unknown as Logic).hosts = { mapHost: map, uiHost: new Node("rt-ui", [186, 0, 1440, 900]) };
    L.kitMapEl = () => new Node("kit-mbox", [186, 0, 1440, 900]);
    const at: Record<string, Node[]> = {
      '#kit-map .kit-mseg[data-rt="layers"]': [new Node("kit-mseg", [1303, 72, 1367, 116])],
      '#kit-map .kit-mseg[data-rt="pic"]': [new Node("kit-mseg", [556, 808, 713, 852])],
      '#kit-map .kit-mseg[data-rt="locate"]': [new Node("kit-mseg", [1337, 714, 1423, 758])],
      '#kit-map .kit-mseg[data-rt="zoom"]': [new Node("kit-mseg", [1379, 766, 1423, 852])],
      ".rt-ui > .rt-rail .rt-tools": [new Node("rt-tools", [556, 72, 592, 355])],
      ".rt-map .maplibregl-ctrl-bottom-right": [new Node("maplibregl-ctrl-bottom-right", [556, 864, 1440, 900])],
      ".rt-keyb": [new Node("rt-keyb", [968, 788, 1328, 824])],
      // Left of the line: outside the map, so it counts for nothing.
      ".sv-hd .sv-logo": [new Node("sv-logo", [28, 12, 150, 60])],
      ".sv-hd .sv-search": [new Node("sv-search", [192, 19, 752, 55])],
      ".sv-main > .pg-head": [new Node("pg-head", [198, 72, 544, 124])],
      ".pg-maps > .pg-left": [new Node("pg-left", [198, 124, 544, 888])],
      ".kit-mapk > .kit-mstat": [new Node("kit-mstat", [968, 824, 1328, 844])],
      ".pg-mapcol > .pg-foot": [new Node("pg-foot", [968, 844, 1328, 852])],
      // Hidden (the key folded): nothing.
      ".kit-mapk > .kit-mleg": [new Node("kit-mleg hidden", [968, 600, 1328, 788])],
    };
    vi.stubGlobal("document", { querySelectorAll: (q: string) => at[q] ?? [] });
    vi.stubGlobal("getComputedStyle", (e: Node) => ({ visibility: e.cls.includes("hidden") ? "hidden" : "visible" }));
    const n = (q: string) => box(at[q]![0]!);
    expect(L.rtClearRects()).toEqual({
      rects: ['#kit-map .kit-mseg[data-rt="layers"]', '#kit-map .kit-mseg[data-rt="pic"]', '#kit-map .kit-mseg[data-rt="locate"]', '#kit-map .kit-mseg[data-rt="zoom"]', ".rt-ui > .rt-rail .rt-tools", ".rt-map .maplibregl-ctrl-bottom-right", ".rt-keyb"].map(n),
      cover: [".sv-hd .sv-search", ".sv-main > .pg-head", ".pg-maps > .pg-left", ".kit-mapk > .kit-mstat", ".pg-mapcol > .pg-foot"].map(n),
      moveRadii: RAIL_MOVE_RADII,
      // A mark shows only whole: one the box's edge keeps partly under the credit lines is hidden, not drawn under them.
      wholeOnly: true,
    });
    // A finger (UX review 8): every rectangle grows by 6 px, so a pin's 44 px target never reaches under the rail.
    L._rtCoarse = true;
    const grown = (q: string) => { const b = n(q); return { left: b.left - 6, top: b.top - 6, right: b.right + 6, bottom: b.bottom + 6 }; };
    expect(L.rtClearRects().rects[4]).toEqual(grown(".rt-ui > .rt-rail .rt-tools"));
    expect(L.rtClearRects().cover[2]).toEqual(grown(".pg-maps > .pg-left"));
    L._rtCoarse = false;
    // The phone keeps its own (MT5): no filled-page part.
    L.setState({ rtPhone: true });
    expect(L.rtClearRects().moveRadii).not.toBe(RAIL_MOVE_RADII);
  });

  it("opens the list by default at 1200 px and wider, and keeps the viewer's choice in this browser (or renders without it)", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    const L = ready({ rtWide: false });
    expect(L.rtListOpen()).toBe(false);
    L.setState({ rtWide: true });
    expect(L.rtListOpen()).toBe(true);
    expect(L.renderVals().rtFill).toMatchObject({ open: true, key: false, tab: "props" });
    L.rtListTog();
    expect(L.state.rtList).toBe(false);
    expect(kept.get("rooftec.mapsLayout.v1")).toBe('{"list":false,"key":false}');
    L.rtKeyTog();
    expect(kept.get("rooftec.mapsLayout.v1")).toBe('{"list":false,"key":true}');
    // A new board reads them back.
    const again = board();
    expect([again.state.rtList, again.state.rtKeyOpen]).toEqual([false, true]);
    // The pill's Storms opens the list on that tab, with the focus on the tab.
    const focus = vi.fn();
    L.pgFocusLater = focus;
    L.rtListShow("storms");
    expect([L.state.rtList, L.state.pgTab]).toEqual([true, "storms"]);
    expect(focus).toHaveBeenCalledWith("#pg-tab-storms");
    // A store that throws: the defaults, and the buttons still work.
    vi.stubGlobal("window", { get localStorage() { throw new Error("blocked"); } });
    const blocked = board();
    expect([blocked.state.rtList, blocked.state.rtKeyOpen]).toEqual([null, false]);
    expect(() => blocked.rtKeyTog()).not.toThrow();
    expect(blocked.state.rtKeyOpen).toBe(true);
  });

  it("names what Map key opens (the storm key only with a storm day on) and draws nothing while the map failed", () => {
    const L = ready({ pgTab: "storms", pgDay: "2025-07-09" });
    expect(L.renderVals().rtFill.keyIds).toBe("rt-keyleg rt-keysleg rt-keyfoot");
    const plain = ready();
    expect(plain.renderVals().rtFill.keyIds).toBe("rt-keyleg rt-keyfoot");
    const failed = board("failed");
    expect(failed.renderVals().rtFill).toBeNull();
  });

  it("folds the open key card on Esc inside it and gives the focus to Map key (judge's graft from C)", () => {
    const L = ready({ rtKeyOpen: true });
    const keyb = { focus: vi.fn() };
    vi.stubGlobal("document", { getElementById: (id: string) => (id === "rt-keyb" ? keyb : null) });
    const e = { key: "Escape", target: { closest: () => ({}) }, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    L.rtKey(e);
    expect(L.state.rtKeyOpen).toBe(false);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(keyb.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Outside the key card, Esc is the map toolbar's as before.
    L.setState({ rtKeyOpen: true });
    L.rtKey({ key: "Escape", target: { closest: () => null }, preventDefault() {}, stopPropagation() {} });
    expect(L.state.rtKeyOpen).toBe(true);
  });

  it("puts the cluster's groups in the page's focus order, places its own buttons, and gives the pinned order back on the phone", () => {
    const L = ready();
    // The groups as the shell's Spanish pass leaves them (code review 1): every word rewritten, the structure the same.
    const seg = (label: string | null, text: string, btn: Record<string, string>) => {
      const n = new Node("kit-mseg", [0, 0, 1, 1]);
      if (label) {
        n.setAttribute("aria-label", label);
        n.setAttribute("role", "group");
      }
      const b = new Node("button", [0, 0, 1, 1], text);
      for (const [k, v] of Object.entries(btn)) b.setAttribute(k, v);
      n.appendChild(b);
      return n;
    };
    const tools = new Node("kit-mtools");
    for (const s of [
      seg("Imagen del mapa", "CalleFoto aérea", { "aria-pressed": "true" }), seg("Acercar o alejar", "+−", { "aria-label": "Acercar" }), seg(null, "Capas", { "aria-haspopup": "menu" }),
      seg(null, "Pantalla completa", { "aria-haspopup": "false" }), seg(null, "Ubicarme", { "aria-haspopup": "false" }),
    ]) tools.appendChild(s);
    const kitMapk = new Node("kit-mapk"), mbox = new Node("kit-mbox"), stat = new Node("kit-mstat");
    kitMapk.appendChild(mbox);
    kitMapk.appendChild(stat);
    const head = new Node("pg-head"), title = new Node("pg-title"), lead = new Node("sv-btn"), date = new Node("pg-date", null, "Saturday, November 14");
    head.appendChild(title);
    head.appendChild(lead);
    title.appendChild(date);
    head.querySelector = (q: string) => (q === ":scope > .pg-title" ? title : q === ".pg-date" ? date : null);
    const left = new Node("pg-left"), leg = new Node("kit-mleg");
    const sel: Record<string, Node> = { ".sv-main > .pg-head": head, ".pg-maps > .pg-left": left, ".pg-maps .kit-mapk > .kit-mleg": leg };
    vi.stubGlobal("document", { querySelector: (q: string) => sel[q] ?? null });
    const hosts = { handleHost: new Node("rt-fillhost"), switchHost: new Node("rt-fillhost"), keyHost: new Node("rt-fillhost") };
    (RT.packs as unknown as Logic).hosts = { ...(RT.packs as unknown as Logic).hosts, ...hosts };
    L.rtAttachFill(mbox, tools);
    const order = () => tools.children.map((c) => c.getAttribute("data-rt"));
    expect(order()).toEqual(["layers", "pic", "locate", "zoom", "full"]);
    expect(head.children).toEqual([title, hosts.switchHost, lead, hosts.handleHost]);
    expect(date.getAttribute("title")).toBe("Saturday, November 14");
    expect(kitMapk.children).toEqual([mbox, hosts.keyHost, stat]);
    expect([left.id, leg.id]).toEqual(["rt-list", "rt-keyleg"]);
    // Again: nothing moves.
    L.rtAttachFill(mbox, tools);
    expect(order()).toEqual(["layers", "pic", "locate", "zoom", "full"]);
    L.setState({ rtPhone: true });
    L.rtAttachFill(mbox, tools);
    expect(order()).toEqual(["pic", "zoom", "layers", "full", "locate"]);
  });

  it("sets html.pg-fill and the layout's variables while filled, and takes them off on the phone and as the board goes", () => {
    const L = ready({ rtWide: true });
    const classes = new Set<string>(), vars = new Map<string, string>();
    const html = {
      clientWidth: 1440,
      classList: { contains: (c: string) => classes.has(c), toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)), remove: (...cs: string[]) => cs.forEach((c) => classes.delete(c)) },
      style: { getPropertyValue: (k: string) => vars.get(k) ?? "", setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) },
    };
    const side = new Node("sv-sidecol", [12, 73, 180, 453]);
    const head = Object.assign(new Node("pg-head", [198, 72, 544, 124]), { offsetHeight: 52 });
    const layers = new Node("kit-mseg", [1303, 72, 1367, 116]);
    const sel: Record<string, Node> = { ".sv-sidecol": side, ".sv-main > .pg-head": head, '#kit-map > .kit-mtools > .kit-mseg[data-rt="layers"]': layers };
    vi.stubGlobal("document", { documentElement: html, querySelector: (q: string) => sel[q] ?? null, querySelectorAll: () => [] });
    vi.stubGlobal("window", { innerWidth: 1440, innerHeight: 900 });
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", overflowY: "visible" }));
    const credits = new Node("maplibregl-ctrl-bottom-right", [556, 864, 1440, 900]);
    (RT.packs as unknown as Logic).hosts = { mapHost: Object.assign(new Node("rt-map", [186, 0, 1440, 900]), { querySelector: () => credits }), uiHost: Object.assign(new Node("rt-ui"), { querySelector: () => null }) };
    expect(L.rtLayout()).toBe(true);
    expect([...classes]).toEqual(["pg-fill"]);
    expect(Object.fromEntries([...vars].filter(([k]) => ["--rt-L", "--rt-pw", "--rt-off", "--rt-railtop", "--rt-fah", "--rt-kw", "--rt-layb", "--rt-keytop", "--rt-pinl"].includes(k)))).toEqual({
      "--rt-L": "186px", "--rt-pw": "346px", "--rt-off": "370px", "--rt-railtop": "72px", "--rt-fah": "36px", "--rt-kw": "360px", "--rt-layb": "116px", "--rt-keytop": "402px", "--rt-pinl": "422px",
    });
    expect(vars.get("--rt-top")).toBe("72px");
    // Nothing changed: nothing is set again.
    expect(L.rtLayout()).toBe(false);
    // The list folded and the key card open; a finger's 60 px pill puts the rail under its foot (code review 5).
    L.setState({ rtList: false, rtKeyOpen: true });
    head.offsetHeight = 60;
    head.r = [198, 72, 560, 132];
    L.rtLayout();
    expect([...classes].sort()).toEqual(["pg-fill", "pg-fold", "pg-keyon"]);
    expect([vars.get("--rt-off"), vars.get("--rt-railtop")]).toEqual(["12px", "140px"]);
    // The view-as bar (UX review 2): every floating part starts 8 px under it.
    sel[".sh-vab"] = new Node("sh-vab", [198, 72, 1423, 114]);
    L.rtLayout();
    expect([vars.get("--rt-top"), vars.get("--rt-railtop")]).toEqual(["122px", "190px"]);
    delete sel[".sh-vab"];
    // A navigation column taller than the window (code review 7): it scrolls on its own.
    const navCard = Object.assign(new Node("sv-side"), { offsetHeight: 800 }), foot = Object.assign(new Node("sv-foot"), { offsetHeight: 90 });
    side.appendChild(navCard);
    side.appendChild(foot);
    L.rtLayout();
    expect(classes.has("pg-sidescroll")).toBe(true);
    expect(vars.get("--rt-sidet")).toBe("73px");
    navCard.offsetHeight = 400;
    L.rtLayout();
    expect(classes.has("pg-sidescroll")).toBe(false);
    // The phone (MT5): none of it.
    L.setState({ rtPhone: true });
    L.rtLayout();
    expect([...classes]).toEqual([]);
    expect(vars.size).toBe(0);
    L.setState({ rtPhone: false });
    L.rtLayout();
    expect(classes.has("pg-fill")).toBe(true);
    L.rtLayoutOff();
    expect([...classes]).toEqual([]);
    expect(vars.size).toBe(0);
  });

  it("puts a property drawer in the list's place, and gives the focus to the handle when the list folds itself (adversarial A2, A3)", () => {
    const L = ready({ rtWide: true });
    const classes = new Set<string>(), vars = new Map<string, string>();
    const html = {
      clientWidth: 1024,
      classList: { contains: (c: string) => classes.has(c), toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)), remove: (...cs: string[]) => cs.forEach((c) => classes.delete(c)) },
      style: { getPropertyValue: (k: string) => vars.get(k) ?? "", setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) },
    };
    const input = new Node("sv-fld", [210, 180, 500, 220]);
    const list = Object.assign(new Node("pg-left", [198, 124, 518, 756]), { contains: (e: unknown) => e === input });
    const handle = { focus: vi.fn() };
    const sel: Record<string, Node> = {
      ".sv-sidecol": new Node("sv-sidecol", [12, 73, 180, 453]),
      ".sv-main > .pg-head": Object.assign(new Node("pg-head", [198, 72, 518, 124]), { offsetHeight: 52 }),
      '#kit-map > .kit-mtools > .kit-mseg[data-rt="layers"]': new Node("kit-mseg", [887, 72, 951, 116]),
      ".pg-maps > .pg-left": list,
    };
    const doc = { documentElement: html, activeElement: input as unknown, querySelector: (q: string) => sel[q] ?? null, querySelectorAll: () => [], getElementById: (id: string) => (id === "rt-lhandle-b" ? handle : null) };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("getComputedStyle", () => ({ display: "block", overflowY: "visible" }));
    const credits = new Node("maplibregl-ctrl-bottom-right", [530, 732, 1024, 768]);
    (RT.packs as unknown as Logic).hosts = { mapHost: Object.assign(new Node("rt-map", [186, 0, 1024, 768]), { querySelector: () => credits }), uiHost: Object.assign(new Node("rt-ui"), { querySelector: () => null }) };
    L.rtLayout();
    expect(classes.has("pg-fold")).toBe(false);
    expect(handle.focus).not.toHaveBeenCalled();
    // The window narrows under 1200 px with the focus in the list's search field: the list folds, and the focus goes to
    // the handle rather than to nowhere.
    L.setState({ rtWide: false });
    L.rtLayout();
    expect(classes.has("pg-fold")).toBe(true);
    expect(handle.focus).toHaveBeenCalledWith({ preventScroll: true });
    doc.activeElement = null;
    // A property drawer (here over the folded list): it stands in the list's place, so the layout is the open list's
    // (the rail right of it) and nothing on the right moves for it.
    sel[".kit-drawer"] = new Node("kit-drawer", [198, 72, 518, 756]);
    L.rtLayout();
    expect([classes.has("pg-drawer"), classes.has("pg-fold")]).toEqual([true, false]);
    expect([vars.get("--rt-off"), vars.get("--rt-railtop"), vars.get("--rt-rx"), vars.get("--rt-crx")]).toEqual(["344px", "72px", "0px", "0px"]);
    // 1024 with the list's room: the key card stacks above Locate me, 360 px wide, left of the app rail.
    expect([vars.get("--rt-kw"), vars.get("--rt-keyr")]).toEqual(["360px", "73px"]);
    delete sel[".kit-drawer"];
    L.rtLayout();
    expect([classes.has("pg-drawer"), classes.has("pg-fold")]).toEqual([false, true]);
    expect(vars.get("--rt-off")).toBe("12px");
  });

  it("resizes the map before it keeps the view in place, so a window crossing 900 or 1200 px keeps the town on screen (code review 2)", () => {
    const L = ready();
    const calls: string[] = [];
    let size = { w: 1254, h: 900 };
    const m = {
      getPadding: () => ({ top: 60, right: 80, bottom: 96, left: 414 }),
      getCanvas: () => ({ clientWidth: size.w, clientHeight: size.h }),
      resize: () => { calls.push("resize"); size = { w: 614, h: 900 }; },
      unproject: () => { calls.push("unproject " + size.w); return { lng: -96.73, lat: 43.54 }; },
      setPadding() {},
      jumpTo: () => calls.push("jumpTo"),
    };
    L._rt = { map: () => m };
    L._rtPadded = true;
    (RT.packs as unknown as Logic).hosts = { mapHost: new Node("rt-map", [186, 0, 800, 900]), uiHost: Object.assign(new Node("rt-ui"), { querySelector: () => null }) };
    L.rtPad(null);
    expect(calls).toEqual(["resize", "unproject 614", "jumpTo"]);
    // Same size: no resize.
    calls.length = 0;
    L.rtPad(null);
    expect(calls).toEqual(["unproject 614", "jumpTo"]);
  });

  it("keeps a fit clear of Layers and the open key card (UX review 3)", () => {
    const L = ready({ rtKeyOpen: true });
    const fitTo = vi.fn();
    L._rt = { fitTo, map: () => ({ getPadding: () => ({ top: 60, right: 80, bottom: 96, left: 414 }) }) };
    (RT.packs as unknown as Logic).hosts = { mapHost: new Node("rt-map", [186, 0, 1440, 900]), uiHost: new Node("rt-ui") };
    const sel: Record<string, Node> = { ".rt-keyb": new Node("rt-keyb", [968, 500, 1328, 536]), '#kit-map > .kit-mtools > .kit-mseg[data-rt="layers"]': new Node("kit-mseg", [1303, 72, 1367, 116]) };
    vi.stubGlobal("document", { querySelector: (q: string) => sel[q] ?? null });
    L.rtOppFit([-96.8, 43.5, -96.7, 43.6]);
    expect(fitTo).toHaveBeenCalledWith([-96.8, 43.5, -96.7, 43.6], { padding: { top: 68, right: 1254 - 782 + 12 - 80, bottom: 24, left: 24 }, maxZoom: 16 });
    // Folded: 24 px at the right.
    L.setState({ rtKeyOpen: false });
    L.rtOppFit([-96.8, 43.5, -96.7, 43.6]);
    expect(fitTo).toHaveBeenLastCalledWith([-96.8, 43.5, -96.7, 43.6], { padding: { top: 68, right: 24, bottom: 24, left: 24 }, maxZoom: 16 });
  });
});

// The map opens around the device's location, else the company (Carson, 2026-11-30; constants.md MAP-1).
describe("the opening view of the live map", () => {
  const COMPANY: [number, number] = [-96.82, 43.53];
  const JOBS_FILE = {
    jobs: [
      { id: "P-1001", step: "leads", at: COMPANY, approximate: false, building: null, how: "census", matched: "SYNTHETIC", snapM: null, note: "the company's own building" },
      { id: "P-1043", step: "quote", at: [-96.75, 43.6], approximate: false, building: null, how: "census", matched: "SYNTHETIC", snapM: 5, note: null },
    ],
    notPinned: [],
  };
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  function opening(hash = "") {
    vi.stubGlobal("window", { location: { hash } });
    const L = board();
    (RT.packs as unknown as Logic).jobs = JOBS_FILE;
    const moves: unknown[][] = [];
    const showMe = vi.fn();
    L._rt = { easeTo: (...a: unknown[]) => moves.push(a), showMe, zoom: () => 15, map: () => null };
    L._rtRun = 1;
    L.setState({ rtMode: "ready" });
    L.rtOpenResolve();
    return { L, moves, showMe };
  }
  /** A stubbed browser: its position call answers with `answer`, and the permission says `perm`. */
  function browser(answer: "ok" | "error" | "never", perm: "granted" | "prompt" | "denied" | "none" = "prompt", at = [-96.78, 43.56]) {
    const getCurrentPosition = vi.fn((ok: (p: Logic) => void, fail: (e: Logic) => void, _opts?: Logic) => {
      if (answer === "ok") ok({ coords: { longitude: at[0], latitude: at[1] } });
      else if (answer === "error") fail({ code: 1 });
    });
    const query = vi.fn(() => Promise.resolve({ state: perm }));
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition }, ...(perm === "none" ? {} : { permissions: { query } }) });
    return { getCurrentPosition, query };
  }

  it("starts at the company at the opening zoom, read from the packed job whose own building it is", () => {
    const { L } = opening();
    expect(L._rtOpen).toEqual({ center: COMPANY, zoom: OPEN_ZOOM, from: "company" });
  });

  it("starts at the city view only when the company's job is not packed", () => {
    const { L } = opening();
    (RT.packs as unknown as Logic).jobs = { jobs: [JOBS_FILE.jobs[1]], notPinned: [] };
    L.rtOpenResolve();
    expect(L._rtOpen.from).toBe("city");
  });

  it("opens at the pin a link names, and asks the browser nothing", async () => {
    const { L, moves } = opening("#property=P-1043");
    const b = browser("ok");
    expect(L._rtOpen).toEqual({ center: [-96.75, 43.6], zoom: OPEN_ZOOM, from: "link" });
    L.rtOpenLocate(1);
    await flush();
    expect(b.getCurrentPosition).not.toHaveBeenCalled();
    expect(b.query).not.toHaveBeenCalled();
    expect(moves).toEqual([]);
  });

  it("moves to the device at the opening zoom when it answers before the person touched the map, and shows the dot", async () => {
    const { L, moves, showMe } = opening();
    const b = browser("ok");
    L.rtOpenLocate(1);
    await flush();
    expect(b.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(b.getCurrentPosition.mock.calls[0]![2]).toMatchObject({ enableHighAccuracy: false, timeout: 10000 });
    expect(moves).toEqual([[[-96.78, 43.56], OPEN_ZOOM]]);
    expect(showMe).toHaveBeenCalledWith([-96.78, 43.56]);
    expect(L.state).toMatchObject({ pgMe: true, pgMeAsked: true, pgMeOff: false });
    expect(L._rtOpen).toEqual({ center: [-96.78, 43.56], zoom: OPEN_ZOOM, from: "device" });
    // The position is never kept in state.
    expect(JSON.stringify(L.state)).not.toContain("43.56");
  });

  it("shows the dot but leaves the map where it is when the person moved it first", async () => {
    const { L, moves, showMe } = opening();
    browser("ok");
    L._rtMoved = true;
    L.rtOpenLocate(1);
    await flush();
    expect(moves).toEqual([]);
    expect(showMe).toHaveBeenCalled();
  });

  it("leaves the map where it is when the person opened a card before the answer came (code audit, 2026-12-07)", async () => {
    const { L, moves, showMe } = opening();
    browser("ok");
    L.setState({ rtCard: { kind: "building", id: 7 } });
    L.rtOpenLocate(1);
    await flush();
    expect(moves).toEqual([]);
    expect(showMe).toHaveBeenCalled();
  });

  it("counts opening a pin's card as the person picking a place, even once the card is closed", async () => {
    const { L, moves } = opening();
    browser("ok");
    L.rtOpenPin("P-1043");
    L.setState({ rtCard: null });
    L.rtOpenLocate(1);
    await flush();
    expect(L._rtMoved).toBe(true);
    expect(moves).toEqual([]);
  });

  it("counts a move the person makes, but not a resize, nor the board's own moves", () => {
    const { L } = opening();
    const on: Record<string, () => void> = {};
    let at = { lng: -96.82, lat: 43.53 }, zoom = 15;
    L._rt.map = () => ({ on: (ev: string, fn: () => void) => (on[ev] = fn), getCenter: () => at, getZoom: () => zoom });
    L.rtWatchMoves();
    // A resize ends where it began.
    on.moveend!();
    expect(L._rtMoved).toBeFalsy();
    // The board's own padding jump moves the centre, and the new place is the base.
    L.rtOwn(() => {
      at = { lng: -96.81, lat: 43.53 };
      on.moveend!();
    });
    on.moveend!();
    expect(L._rtMoved).toBeFalsy();
    // A drag, a wheel or a zoom button ends elsewhere.
    zoom = 16;
    on.moveend!();
    expect(L._rtMoved).toBe(true);
  });

  it("does not take its own late move to the device for the person's", async () => {
    const { L } = opening();
    const on: Record<string, () => void> = {};
    let at = { lng: -96.82, lat: 43.53 };
    L._rt.map = () => ({ on: (ev: string, fn: () => void) => (on[ev] = fn), getCenter: () => at, getZoom: () => 15 });
    L._rt.easeTo = () => {};
    L.rtWatchMoves();
    browser("ok");
    L.rtOpenLocate(1);
    await flush();
    at = { lng: -96.78, lat: 43.56 };
    on.moveend!();
    expect(L._rtMoved).toBeFalsy();
  });

  it("does not call the browser in a frame whose policy bars geolocation", async () => {
    const { L, moves } = opening();
    const b = browser("ok", "granted");
    vi.stubGlobal("document", { permissionsPolicy: { allowsFeature: (f: string) => f !== "geolocation" } });
    L.rtOpenLocate(1);
    await flush();
    expect(b.query).not.toHaveBeenCalled();
    expect(b.getCurrentPosition).not.toHaveBeenCalled();
    expect(moves).toEqual([]);
  });

  it("does nothing visible when the position fails or times out", async () => {
    const { L, moves, showMe } = opening();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    browser("error");
    L.rtOpenLocate(1);
    await flush();
    expect(moves).toEqual([]);
    expect(showMe).not.toHaveBeenCalled();
    expect(L.state).toMatchObject({ pgMe: false, pgMeAsked: false, pgMeOff: false, pgMsg: "" });
    expect(warn).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    warn.mockRestore();
    err.mockRestore();
  });

  it("does not hang or move when the browser never answers", async () => {
    const { L, moves } = opening();
    browser("never");
    L.rtOpenLocate(1);
    await flush();
    expect(moves).toEqual([]);
    expect(L._rtOpen.from).toBe("company");
  });

  it("does not call the browser when the permission is already denied (an iframe without the policy reads as denied)", async () => {
    const { L, moves } = opening();
    const b = browser("ok", "denied");
    L.rtOpenLocate(1);
    await flush();
    expect(b.query).toHaveBeenCalledWith({ name: "geolocation" });
    expect(b.getCurrentPosition).not.toHaveBeenCalled();
    expect(moves).toEqual([]);
  });

  it("asks without a permission query, and does nothing without geolocation at all", async () => {
    const { L, moves } = opening();
    const b = browser("ok", "none");
    L.rtOpenLocate(1);
    await flush();
    expect(b.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(moves.length).toBe(1);
    vi.stubGlobal("navigator", {});
    expect(() => opening().L.rtOpenLocate(1)).not.toThrow();
  });

  it("keeps the company when the device is outside the stored area: no dot, no move", async () => {
    const { L, moves, showMe } = opening();
    browser("ok", "granted", [-93.27, 44.98]);
    L.rtOpenLocate(1);
    await flush();
    expect(moves).toEqual([]);
    expect(showMe).not.toHaveBeenCalled();
    expect(L._rtOpen.from).toBe("company");
  });

  it("drops an answer that comes after the map was left or restarted", async () => {
    const { L, moves } = opening();
    browser("ok", "granted");
    L.rtOpenLocate(1);
    L._rtGone = true;
    await flush();
    expect(moves).toEqual([]);
    const second = opening();
    browser("ok", "granted");
    second.L._rtRun = 2;
    second.L.rtOpenLocate(1);
    await flush();
    expect(second.moves).toEqual([]);
  });

  it("returns to the resolved opening view on Reset, the device's when it was found", async () => {
    const { L, moves } = opening();
    L.pgReset();
    expect(moves.at(-1)).toEqual([COMPANY, OPEN_ZOOM]);
    browser("ok", "granted");
    L.rtOpenLocate(1);
    await flush();
    L.pgReset();
    expect(moves.at(-1)).toEqual([[-96.78, 43.56], OPEN_ZOOM]);
  });

  it("Locate me zooms in to at least the opening zoom", () => {
    const { L, moves } = opening();
    browser("ok");
    L.pgShowMe();
    expect(moves).toEqual([[[-96.78, 43.56], OPEN_ZOOM]]);
  });
});
