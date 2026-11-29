// The live map engine (2026-11-28; docs/plan/map-toolbar-spec.md §8.1, §11.5; mount design §9), on a fake MapLibre and
// a fake terra-draw: the attribution control, the map's options, the failure paths, the layers and marks, and the
// drawing tools mapped to terra-draw modes and back to the tool reducer's events. Also: the shared map modules stay
// free of live map addresses.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as aerial from "../../app/map/aerial";
import { attributionLines, DRAFT_CREDITS } from "../../app/map/credits";
import * as flight from "../../app/map/flight";
import type { Position } from "../../app/map/geometry";
import { CLOSE_PX, committedPositions, createLiveMap, drawModeFor, hatchPattern, isGuidanceFeature, isReversedRing, LIVE_IDS, markClearOf, shapesOf, TERRA_DRAW_MODE, type LiveMapOptions } from "../../app/map/live-map";
import { decodeBuildings, encodeBuildings } from "../../app/map/pack";
import { simplify } from "../../app/map/geometry";
import { outlookFeatures, radarBandCells, type StormPoint } from "../../app/map/storm-day";
import { measureReadout } from "../../app/map/rail";
import { INITIAL_TOOL_STATE, LASSO_TOLERANCE_M, toolReducer, type Tool, type ToolEvent } from "../../app/map/tools";

// ---- Fakes --------------------------------------------------------------------------------------------------------

class FakeElement {
  attrs: Record<string, string> = {};
  className = "";
  textContent = "";
  dataset: Record<string, string> = {};
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  constructor(public tagName: string) {}
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  removeAttribute(k: string) {
    delete this.attrs[k];
  }
  addEventListener(type: string, fn: (e: unknown) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  click() {
    for (const fn of this.listeners.click ?? []) fn({ stopPropagation() {} });
  }
}
const fakeDocument = { createElement: (tag: string) => new FakeElement(tag.toUpperCase()) };

class FakeMap {
  static last: FakeMap;
  handlers = new Map<string, Array<(e?: any) => void>>();
  controls: any[] = [];
  removedControls: any[] = [];
  sources = new Map<string, any>();
  layers = new Map<string, any>();
  images = new Map<string, any>();
  canvas = Object.assign(new FakeElement("CANVAS"), { attrs: { role: "region", "aria-label": "Map" } as Record<string, string> });
  boxZoom = { enabled: true, enable: () => (this.boxZoom.enabled = true), disable: () => (this.boxZoom.enabled = false) };
  doubleClickZoom = { enabled: true, enable: () => (this.doubleClickZoom.enabled = true), disable: () => (this.doubleClickZoom.enabled = false) };
  pans: Array<{ offset: unknown; options: unknown }> = [];
  touchZoomRotate = { rotation: true, disableRotation: () => (this.touchZoomRotate.rotation = false) };
  zoomLevel = 15;
  rendered: any[] = [];
  eased: any[] = [];
  removed = false;
  constructor(public options: any) {
    FakeMap.last = this;
  }
  on(type: string, fn: (e?: any) => void) {
    (this.handlers.get(type) ?? this.handlers.set(type, []).get(type)!).push(fn);
  }
  fire(type: string, e?: any) {
    for (const fn of this.handlers.get(type) ?? []) fn(e);
  }
  getCanvas() {
    return this.canvas;
  }
  addControl(c: any) {
    this.controls.push(c);
  }
  removeControl(c: any) {
    this.removedControls.push(c);
    this.controls = this.controls.filter((x) => x !== c);
  }
  getStyle() {
    return { layers: [{ id: "land", type: "fill" }, { id: "oneway", type: "symbol" }, { id: "roads", type: "line" }, { id: "aerial-naip-2023", type: "raster" }, { id: "street-names", type: "symbol" }] };
  }
  addSource(id: string, s: any) {
    if (this.sources.has(id)) throw new Error(`source ${id} twice`);
    this.sources.set(id, { ...s, setData(d: unknown) { this.data = d; } });
  }
  getSource(id: string) {
    return this.sources.get(id);
  }
  addLayer(l: any, before?: string) {
    if (this.layers.has(l.id)) throw new Error(`layer ${l.id} twice`);
    this.layers.set(l.id, { ...l, before });
  }
  getLayer(id: string) {
    return this.layers.get(id) ?? (this.getStyle().layers.some((l) => l.id === id) ? { id } : undefined);
  }
  setLayoutProperty(id: string, k: string, v: unknown) {
    const l = this.layers.get(id) ?? { id };
    l.layout = { ...l.layout, [k]: v };
    this.layers.set(id, l);
  }
  setFilter(id: string, f: unknown) {
    this.layers.get(id).filter = f;
  }
  setPaintProperty(id: string, k: string, v: unknown) {
    const l = this.layers.get(id);
    l.paint = { ...l.paint, [k]: v };
  }
  addImage(id: string, img: unknown) {
    this.images.set(id, img);
  }
  hasImage(id: string) {
    return this.images.has(id);
  }
  getZoom() {
    return this.zoomLevel;
  }
  getCenter() {
    return { lng: -96.73, lat: 43.55 };
  }
  getBounds() {
    return { getWest: () => -96.76, getSouth: () => 43.53, getEast: () => -96.7, getNorth: () => 43.57 };
  }
  queryRenderedFeatures(_box: unknown, opts: { layers: string[] }) {
    return this.rendered.filter((f) => opts.layers.includes(f.layer.id));
  }
  // One degree is 10,000 px: enough for the finger-width tests.
  project([lng, lat]: Position) {
    return { x: (lng + 96.73) * 10_000, y: (43.55 - lat) * 10_000 };
  }
  unproject([x, y]: [number, number]) {
    return { lng: x / 10_000 - 96.73, lat: 43.55 - y / 10_000 };
  }
  easeTo(o: unknown) {
    this.eased.push(o);
  }
  zoomIn() {}
  zoomOut() {}
  panBy(offset: unknown, options: unknown) {
    this.pans.push({ offset, options });
  }
  resize() {}
  remove() {
    this.removed = true;
  }
  visible(id: string) {
    return this.layers.get(id)?.layout?.visibility !== "none";
  }
}
class FakeAttribution {
  constructor(public options: { compact?: boolean; customAttribution?: string }) {}
}
class FakeMarker {
  static all: FakeMarker[] = [];
  element: FakeElement;
  lngLat: unknown;
  added = false;
  constructor(o: { element: FakeElement }) {
    this.element = o.element;
    FakeMarker.all.push(this);
  }
  offset: [number, number] = [0, 0];
  setLngLat(l: unknown) {
    this.lngLat = l;
    return this;
  }
  setOffset(o: [number, number]) {
    this.offset = o;
    return this;
  }
  addTo() {
    this.added = true;
    return this;
  }
  remove() {
    this.added = false;
    return this;
  }
}
const setWorkerUrl = vi.fn();
const setStyle = vi.fn();
const fakeMaplibre = { Map: FakeMap, AttributionControl: FakeAttribution, Marker: FakeMarker, setWorkerUrl, setStyle };

const modeOptions: Array<[string, any]> = [];
const mode = (name: string) =>
  class {
    mode = name;
    constructor(public options?: any) {
      modeOptions.push([name, options]);
    }
  };
class FakeTerraDraw {
  static last: FakeTerraDraw | null = null;
  modeName = "static";
  state = "started";
  enabled = false;
  calls: string[] = [];
  store = new Map<string | number, any>();
  listeners: Record<string, Array<(...a: any[]) => void>> = { change: [], finish: [] };
  added = 0;
  constructor(public options: any) {
    FakeTerraDraw.last = this;
  }
  start() {
    this.enabled = true;
    this.calls.push("start");
  }
  stop() {
    this.enabled = false;
    this.calls.push("stop");
  }
  setMode(m: string) {
    this.modeName = m;
    this.calls.push(`setMode:${m}`);
  }
  getMode() {
    return this.modeName;
  }
  getModeState() {
    return this.state;
  }
  on(type: string, fn: (...a: any[]) => void) {
    this.listeners[type]!.push(fn);
  }
  clear() {
    this.store.clear();
    this.calls.push("clear");
  }
  getSnapshot() {
    return [...this.store.values()];
  }
  getSnapshotFeature(id: string | number) {
    return this.store.get(id);
  }
  removeFeatures(ids: Array<string | number>) {
    for (const id of ids) this.store.delete(id);
    this.calls.push(`remove:${ids.join(",")}`);
  }
  addFeatures(fs: any[]) {
    return fs.map((f) => {
      const id = `added-${++this.added}`;
      this.store.set(id, { ...f, id });
      return { id, valid: true };
    });
  }
  undo() {
    this.calls.push("undo");
    return false;
  }
  updateFeatureGeometry(id: string | number, g: unknown) {
    this.store.get(id).geometry = g;
  }
  // Test helpers: what terra-draw does on a click, a move and a finish.
  change(f: any) {
    this.store.set(f.id, f);
    for (const fn of this.listeners.change!) fn([f.id], "update");
  }
  finish(f: any, modeName: string) {
    this.store.set(f.id, f);
    for (const fn of this.listeners.finish!) fn(f.id, { mode: modeName, action: "draw" });
  }
}
const fakeTerraDraw = {
  core: {
    TerraDraw: FakeTerraDraw,
    TerraDrawLineStringMode: mode("linestring"),
    TerraDrawPolygonMode: mode("polygon"),
    TerraDrawFreehandMode: mode("freehand"),
    TerraDrawPointMode: mode("point"),
    TerraDrawModeUndoRedo: class ModeUndoRedo {},
  },
  adapter: { TerraDrawMapLibreGLAdapter: class { constructor(public options: any) {} } },
};

/** A click on the fake map at a position, as MapLibre sends one. */
const click = (m: FakeMap, at: Position) => m.fire("click", { lngLat: { lng: at[0], lat: at[1] }, point: m.project(at) });
/** Degrees for a number of the fake map's pixels (10,000 px to the degree). */
const px = (n: number) => n / 10_000;

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const index = decodeBuildings(encodeBuildings([[-96.731, 43.551], [-96.72, 43.56], [-96.9, 43.4]]));
function make(extra: Partial<LiveMapOptions> = {}) {
  const events: ToolEvent[] = [];
  const failures: Array<[string, string | undefined]> = [];
  const views: any[] = [];
  const options: LiveMapOptions = {
    maplibre: fakeMaplibre as any,
    terraDraw: fakeTerraDraw as any,
    container: { ownerDocument: fakeDocument } as unknown as HTMLElement,
    style: { version: 8, sources: {}, layers: [] },
    aerialLayerId: "aerial-naip-2023",
    home: { center: [-96.73, 43.55], zoom: 12 },
    maxBounds: [-97.05, 43.35, -96.45, 43.75],
    index,
    storedArea: [-97.05, 43.35, -96.45, 43.75],
    attribution: { lines: attributionLines(DRAFT_CREDITS), creditsHref: "./map-credits.html" },
    onDraw: (e) => events.push(e),
    onFail: (r, d) => failures.push([r, d]),
    onView: (v) => views.push(v),
    ...extra,
  };
  const live = createLiveMap(options);
  made.push(live);
  return { live, map: FakeMap.last, events, failures, views };
}
const made: Array<{ destroy(): void }> = [];
const attribution = (m: FakeMap) => m.controls.filter((c) => c instanceof FakeAttribution).at(-1) as FakeAttribution;

beforeEach(() => {
  modeOptions.length = 0;
  FakeTerraDraw.last = null;
  FakeMarker.all = [];
  setWorkerUrl.mockClear();
  setStyle.mockClear();
});
afterEach(() => {
  // Destroying clears each map's load timer.
  for (const live of made.splice(0)) live.destroy();
  vi.useRealTimers();
});

// ---- Tests --------------------------------------------------------------------------------------------------------

describe("the map and its credits (§8.1)", () => {
  it("creates the map with no default attribution, no keyboard handler and no rotation or pitch", () => {
    const { map } = make();
    expect(map.options).toMatchObject({ attributionControl: false, keyboard: false, dragRotate: false, touchPitch: false, pitchWithRotate: false, minZoom: 10, maxZoom: 19, center: [-96.73, 43.55], zoom: 12 });
    expect(map.options.maxBounds).toEqual([[-97.05, 43.35], [-96.45, 43.75]]);
    expect(map.touchZoomRotate.rotation).toBe(false);
  });

  it("adds an attribution control that is never compact and holds the lines and Full credits, with no MapLibre link", () => {
    const { map } = make();
    const control = attribution(map);
    expect(control.options.compact).toBe(false);
    const html = control.options.customAttribution!;
    expect(html).not.toMatch(/maplibre/i);
    expect(html).not.toMatch(/http/i);
    expect(html).toContain("OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)");
    expect(html).toContain("Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)");
    expect(html.endsWith('<a href="./map-credits.html">Full credits</a>')).toBe(true);
    // Storm and aerial lines show only while their layers do.
    expect(html).not.toContain("NOAA");
    expect(html).not.toContain("Aerial photo");
  });

  it("takes the canvas out of the tab order and hides it from screen readers", () => {
    const { map } = make();
    expect(map.canvas.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    // MapLibre's own "Map" region is taken off the canvas: the map box (K8) is the one thing announced.
    expect(map.canvas.attrs.role).toBeUndefined();
    expect(map.canvas.attrs["aria-label"]).toBeUndefined();
  });

  it("reads a module namespace with a default export, and never calls setWorkerUrl or setStyle", () => {
    const { map } = make({ maplibre: { default: fakeMaplibre } as any });
    map.fire("load");
    expect(setWorkerUrl).not.toHaveBeenCalled();
    expect(setStyle).not.toHaveBeenCalled();
  });

  it("shows a source's credit only while that source is on the map", async () => {
    const { live, map } = make();
    map.fire("load");
    live.setAerial(true);
    expect(attribution(map).options.customAttribution).toContain("Aerial photo: USDA NAIP 2023");
    expect(map.visible("aerial-naip-2023")).toBe(true);
    live.setAerial(false);
    expect(attribution(map).options.customAttribution).not.toContain("Aerial photo");
    live.setLayers({ dots: false });
    expect(attribution(map).options.customAttribution).not.toContain("Buildings");
    expect(map.removedControls.length).toBeGreaterThan(0);
    expect(map.controls.filter((c) => c instanceof FakeAttribution)).toHaveLength(1);
  });
});

describe("failure (T13)", () => {
  it("calls onFail when the map has not loaded within 15 s", () => {
    vi.useFakeTimers();
    const { failures } = make();
    vi.advanceTimersByTime(14_999);
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(failures.map((f) => f[0])).toEqual(["timeout"]);
  });

  it("does not fail once the map has loaded", () => {
    vi.useFakeTimers();
    const { map, failures } = make();
    map.fire("load");
    vi.advanceTimersByTime(30_000);
    expect(failures).toEqual([]);
  });

  it("fails on a WebGL error, a lost context, or a source error before load, once", () => {
    const a = make();
    a.map.fire("error", { error: new Error("Failed to initialize WebGL") });
    a.map.fire("webglcontextlost");
    expect(a.failures.map((f) => f[0])).toEqual(["device"]);
    const b = make();
    b.map.fire("webglcontextlost");
    expect(b.failures.map((f) => f[0])).toEqual(["context"]);
    const c = make();
    c.map.fire("error", { error: new Error("source failed"), sourceId: "openmaptiles" });
    expect(c.failures.map((f) => f[0])).toEqual(["style"]);
  });

  it("keeps the map on a sprite, glyph or image error before load, as MapView.tsx does; the timer still applies", () => {
    vi.useFakeTimers();
    const { map, failures } = make();
    // MapLibre 6.16 sends sprite and image failures as an error event with no source id.
    map.fire("error", { error: new Error("Failed to load sprite: 503") });
    map.fire("error", { error: new Error("Unable to load glyph range 0-255") });
    expect(failures).toEqual([]);
    vi.advanceTimersByTime(15_000);
    expect(failures.map((f) => f[0])).toEqual(["timeout"]);
  });

  it("reports tile errors after load as tile trouble, not a failure", () => {
    const trouble = vi.fn();
    const { map, failures } = make({ onTileTrouble: trouble });
    map.fire("load");
    map.fire("error", { error: new Error("tile 404"), sourceId: "openmaptiles", tile: {} });
    expect(failures).toEqual([]);
    expect(trouble).toHaveBeenCalledTimes(1);
  });

  it("fails with 'device' when the map cannot be created", async () => {
    class Broken {
      constructor() {
        throw new Error("no WebGL");
      }
    }
    const failures: string[] = [];
    const live = createLiveMap({ ...({} as LiveMapOptions), maplibre: { ...fakeMaplibre, Map: Broken } as any, container: {} as HTMLElement, style: {}, index: null, storedArea: null, attribution: { lines: [], creditsHref: "./c.html" }, onFail: (r) => failures.push(r) });
    made.push(live);
    await flush();
    expect(failures).toEqual(["device"]);
    expect(() => {
      live.setTool("measure-area");
      live.zoomIn();
      live.destroy();
    }).not.toThrow();
  });
});

describe("layers and view", () => {
  it("adds the pinned look on load: bubbles to z13, gray dots with a white edge from z14, rings, and the hatch", () => {
    const ready = vi.fn();
    const { map, views } = make({ onReady: ready });
    map.fire("load");
    expect(ready).toHaveBeenCalled();
    const src = map.sources.get(LIVE_IDS.index);
    expect(src).toMatchObject({ type: "geojson", cluster: true, clusterMaxZoom: 13 });
    expect(src.data.features.map((f: any) => f.id)).toEqual([0, 1, 2]);
    expect(map.layers.get(LIVE_IDS.bubbles)).toMatchObject({ maxzoom: 14, paint: { "circle-color": "rgba(246,247,249,0.94)", "circle-stroke-color": "#5C6673", "circle-stroke-width": 1.5 } });
    // O5: with Canvass status colors on, every index building is "Not visited" (K2); off, the pinned #7C8794.
    expect(map.layers.get(LIVE_IDS.dots)).toMatchObject({ minzoom: 14, paint: { "circle-color": "#9AA6B3", "circle-stroke-color": "#FFFFFF" } });
    expect(map.layers.get(LIVE_IDS.bubbleShadow)).toMatchObject({ maxzoom: 14, paint: { "circle-color": "#0F1B2A", "circle-opacity": 0.15 } });
    // The counts take part in placement, over the outlook labels, so a label gives way to a count (they still always show).
    expect(map.layers.get(LIVE_IDS.counts).layout).toMatchObject({ "text-allow-overlap": true, "text-ignore-placement": false });
    const order = [...map.layers.keys()];
    expect(order.indexOf(LIVE_IDS.outlookLabel)).toBeLessThan(order.indexOf(LIVE_IDS.counts));
    expect(order.indexOf(LIVE_IDS.dots)).toBeLessThan(order.indexOf(LIVE_IDS.outlookLabel));
    expect(map.layers.get(LIVE_IDS.cur).paint["circle-stroke-color"]).toBe("#0F1B2A");
    expect(map.layers.get(LIVE_IDS.open).paint["circle-stroke-color"]).toBe("#2E6BFF");
    expect(LIVE_IDS.radarBands.map((id) => map.layers.get(id).paint["fill-opacity"])).toEqual([0.1, 0.2, 0.36]);
    expect(map.layers.get(LIVE_IDS.radarEdgeLine).paint).toMatchObject({ "line-color": "#475569", "line-dasharray": [4, 2.67] });
    expect(map.layers.get(LIVE_IDS.noCoverageFill).paint["fill-pattern"]).toBe(LIVE_IDS.hatch);
    expect(map.layers.get(LIVE_IDS.storedOutside).paint["fill-pattern"]).toBe(LIVE_IDS.hatch);
    expect(map.images.has(LIVE_IDS.hatch)).toBe(true);
    // Storm and forecast layers go under the street names, over the aerial photo.
    expect(map.layers.get(LIVE_IDS.radarBands[0]).before).toBe("street-names");
    expect(map.layers.get(LIVE_IDS.heatLayer).type).toBe("heatmap");
    expect(views.at(-1)).toMatchObject({ zoom: 15, band: 1, pointsInView: 2, outsideStoredArea: false });
  });

  it("turns the dots the pinned gray while Canvass status colors are off (O5)", () => {
    const { live, map } = make();
    map.fire("load");
    live.setLayers({ colour: false });
    expect(map.layers.get(LIVE_IDS.dots).paint["circle-color"]).toBe("#7C8794");
    live.setLayers({ colour: true });
    expect(map.layers.get(LIVE_IDS.dots).paint["circle-color"]).toBe("#9AA6B3");
  });

  it("leaves out the count bubbles under the controls laid over the map (K11)", () => {
    const { live, map } = make();
    map.fire("load");
    map.zoomLevel = 12;
    expect(map.layers.get(LIVE_IDS.bubbles).filter).toBeUndefined();
    live.setKeepClear([{ left: 0, top: 0, right: 100, bottom: 40 }]);
    for (const id of [LIVE_IDS.bubbleShadow, LIVE_IDS.bubbles, LIVE_IDS.counts]) {
      const f = map.layers.get(id).filter;
      expect(f[0]).toBe("!");
      expect(f[1][0]).toBe("within");
      expect(f[1][1].type).toBe("MultiPolygon");
    }
    // The rectangle, padded by the largest bubble's radius, in map positions.
    const ring = map.layers.get(LIVE_IDS.bubbles).filter[1][1].coordinates[0][0];
    expect(ring[0][0]).toBeCloseTo(-96.73 - 26 / 10_000, 6);
    expect(ring[2][0]).toBeCloseTo(-96.73 + 126 / 10_000, 6);
    live.setKeepClear([]);
    expect(map.layers.get(LIVE_IDS.bubbles).filter).toBeNull();
  });

  it("keeps a credit line while its data shows outside its layer (R4)", () => {
    const { live, map } = make();
    map.fire("load");
    live.setLayers({ dots: false });
    expect(attribution(map).options.customAttribution).not.toContain("Buildings:");
    live.setCreditsInUse(["buildings"]);
    expect(attribution(map).options.customAttribution).toContain("Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)");
    live.setCreditsInUse([]);
    expect(attribution(map).options.customAttribution).not.toContain("Buildings:");
  });

  it("counts no points while the dots are off, and toggles the index layers", () => {
    const { live, map, views } = make();
    map.fire("load");
    live.setLayers({ dots: false });
    expect(views.at(-1).pointsInView).toBe(0);
    expect(map.visible(LIVE_IDS.dots)).toBe(false);
    expect(live.pointsInView()).toEqual([]);
    live.setLayers({ dots: true });
    expect(map.visible(LIVE_IDS.dots)).toBe(true);
    expect(live.pointsInView()).toEqual([1, 0]);
  });

  it("puts a storm day on the map: report marks as kit buttons, the radar bands and the stored-area hatch", () => {
    const reports: StormPoint[] = [
      { id: "h1", kind: "hail", time: "2025-07-09T21:52:00Z", magnitude: 1.75, lat: 43.53, lon: -96.8 },
      { id: "w1", kind: "wind", time: "2025-07-09T22:05:00Z", magnitude: 60, lat: 43.5, lon: -96.7 },
    ];
    const opened: string[] = [];
    const { live, map } = make({ onReport: (id) => opened.push(id) });
    map.fire("load");
    const radarGeo = radarBandCells({ west: -96.8, north: 43.6, nx: 2, ny: 1, dlon: 0.01, dlat: 0.01, values: [30, -3] });
    live.setStormDay({ day: "2025-07-09", reports, radarGeo });
    expect(FakeMarker.all).toHaveLength(2);
    const [h, w] = FakeMarker.all as [FakeMarker, FakeMarker];
    expect(h.added && w.added).toBe(true);
    expect(h.element.tagName).toBe("BUTTON");
    expect(h.element.className).toBe("kit-mark sv-f pg-rep");
    expect(h.element.textContent).toBe("H");
    expect(h.element.attrs["aria-label"]).toBe("Hail report, 1.75 in reported, Wed Jul 9, 4:52 pm. Open the report");
    expect(h.element.attrs["aria-haspopup"]).toBe("dialog");
    expect(w.element.className).toBe("kit-mark sv-f pg-rep is-w58");
    w.element.click();
    expect(opened).toEqual(["w1"]);
    expect(map.sources.get(LIVE_IDS.radar).data.features).toHaveLength(1);
    expect(map.sources.get(LIVE_IDS.noCoverage).data.features).toHaveLength(1);
    expect(map.visible(LIVE_IDS.radarBands[1])).toBe(true);
    expect(map.visible(LIVE_IDS.storedOutside)).toBe(true);
    const html = attribution(map).options.customAttribution!;
    expect(html).toContain("Storm reports: NOAA/NWS SPC");
    expect(html).toContain("Radar hail: derived from NOAA MRMS. Not endorsed by NOAA.");
    live.setLayers({ reports: false });
    expect(h.added).toBe(false);
    expect(attribution(map).options.customAttribution).not.toContain("Storm reports");
    live.setStormDay(null);
    expect(map.visible(LIVE_IDS.radarBands[1])).toBe(false);
    expect(map.visible(LIVE_IDS.storedOutside)).toBe(false);
    expect(attribution(map).options.customAttribution).not.toContain("NOAA");
  });

  it("shows the storm outlook on its own Layers row, with or without a storm day (O17, R2)", () => {
    const { live, map } = make();
    map.fire("load");
    const geometry = { type: "Polygon", coordinates: [[[-97, 43], [-96, 43], [-96, 44], [-97, 43]]] };
    live.setOutlook(outlookFeatures({ categorical: { features: [{ properties: { words: "Marginal Risk" }, geometry }] } }));
    expect(map.visible(LIVE_IDS.outlookFill)).toBe(false);
    expect(attribution(map).options.customAttribution).not.toContain("Storm Prediction Center");
    live.setLayers({ outlook: true });
    expect(map.visible(LIVE_IDS.outlookFill)).toBe(true);
    expect(map.sources.get(LIVE_IDS.outlook).data.features[0].properties.label).toBe("Marginal Risk (forecast, valid time unknown)");
    expect(attribution(map).options.customAttribution).toContain("Source: NOAA/NWS Storm Prediction Center. Not endorsed by NOAA.");
    live.setStormDay({ day: "2025-07-09", reports: [], radarGeo: null });
    live.setStormDay(null);
    expect(map.visible(LIVE_IDS.outlookFill)).toBe(true);
    live.setOutlook(null);
    expect(map.visible(LIVE_IDS.outlookFill)).toBe(false);
    expect(map.sources.get(LIVE_IDS.outlook).data.features).toEqual([]);
  });

  it("spreads marks that overlap, keeps them clear of the controls, and takes marks out of view out of the tab order (K11)", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 800, clientHeight: 600 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    const at = (id: string, kind: StormPoint["kind"], lon: number, lat: number): StormPoint => ({ id, kind, time: "2025-07-10T05:44:00Z", magnitude: kind === "wind" ? 61 : 1, lat, lon });
    // Fake projection: x = (lon + 96.73) * 10,000, y = (43.55 - lat) * 10,000.
    live.setKeepClear([{ left: 0, top: 0, right: 400, bottom: 40 }]);
    live.setStormDay({ day: "2025-07-09", reports: [at("w1", "wind", -96.7, 43.52), at("h1", "hail", -96.7, 43.52), at("h2", "hail", -96.5, 43.52), at("h3", "hail", -96.72, 43.549)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    // Two marks on one point: fanned out left and right, in id order, a mark's width apart.
    expect(m("h1").offset).toEqual([-14, 0]);
    expect(m("w1").offset).toEqual([14, 0]);
    // A mark under the cluster's band moves just below it.
    expect(m("h3").offset).toEqual([0, 44]);
    // A mark outside the box keeps its place and is no Tab stop; the others stay in the tab order.
    expect(m("h2").offset).toEqual([0, 0]);
    expect(m("h2").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("h1").element.attrs.tabindex).toBeUndefined();
  });

  it("moves a mark under two touching controls to an exit clear of both, never back under the other (K11, MT5)", () => {
    // The phone: the Tools button (8..56 x 400..448) sits 6 px above the credit lines (0..390 x 454..495). Padded by a
    // coarse mark's 22 px radius and 2 px, the two overlap, so the old rule bounced a mark out of one under the other.
    const tools = { left: 8, top: 400, right: 56, bottom: 448 };
    const credits = { left: 0, top: 454, right: 390, bottom: 495 };
    const box = { width: 390, height: 495 };
    const under = { x: 40, y: 440 };
    const q = markClearOf(under, [tools, credits], box, 22);
    // The nearest exit clear of both: above the Tools button (its padded top, 400 - 24).
    expect(q).toEqual({ x: 40, y: 376 });
    const clear = (p: { x: number; y: number }) => [tools, credits].every((c) => !(p.x > c.left - 24 && p.x < c.right + 24 && p.y > c.top - 24 && p.y < c.bottom + 24));
    expect(clear(q)).toBe(true);
    // In the other order the answer is the same: the exits of every rectangle the mark is in are weighed together.
    expect(markClearOf(under, [credits, tools], box, 22)).toEqual(q);
    // The old rule (out of each in turn) moved it down out of the Tools button to (40, 472), then up out of the credit
    // lines to (40, 430): back under the Tools button.
    expect(clear({ x: 40, y: 430 })).toBe(false);
    // A mark under the credit lines only, beside the Tools button, goes straight up.
    expect(markClearOf({ x: 200, y: 470 }, [tools, credits], box, 22)).toEqual({ x: 200, y: 430 });
    // A mark under no control stays where it is.
    expect(markClearOf({ x: 200, y: 200 }, [tools, credits], box, 22)).toEqual({ x: 200, y: 200 });
    // With no clear exit at all, it falls back to the nearest exit of each in turn, inside the box.
    const wall = [{ left: 0, top: 0, right: 390, bottom: 495 }];
    expect(markClearOf({ x: 200, y: 200 }, wall, box, 22)).toEqual({ x: 200, y: 200 });
  });

  it("spreads a report mark clear of a phone's touching controls on the map (K11, MT5)", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 390, clientHeight: 495 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    live.setKeepClear([{ left: 8, top: 400, right: 56, bottom: 448 }, { left: 0, top: 454, right: 390, bottom: 495 }]);
    // Fake projection: x = (lon + 96.73) * 10,000, y = (43.55 - lat) * 10,000: the mark's point is at (40, 450), under
    // both padded rectangles.
    live.setStormDay({ day: "2025-07-09", reports: [{ id: "h1", kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.55 - 0.045, lon: -96.73 + 0.004 }], radarGeo: null });
    const m = FakeMarker.all.find((x) => x.element.dataset.report === "h1")!;
    // Not coarse: a 12 px mark, padded by 14. Right of the Tools button is under the credit lines' padding, and above the
    // credit lines is under the Tools button's: the one clear way out is above the Tools button, at 400 - 14 = 386.
    expect(m.offset).toEqual([0, -64]);
  });

  it("picks the nearest dot within a finger's width, and rings the picked and open buildings", () => {
    const { live, map } = make();
    map.fire("load");
    const at = (lng: number, lat: number) => ({ type: "Point", coordinates: [lng, lat] });
    map.rendered = [
      { id: 0, layer: { id: LIVE_IDS.dots }, properties: {}, geometry: at(-96.731, 43.551) },
      { id: 1, layer: { id: LIVE_IDS.dots }, properties: {}, geometry: at(-96.7295, 43.551) },
    ];
    const p0 = map.project([-96.731, 43.551]);
    expect(live.pickAt({ x: p0.x + 3, y: p0.y })).toEqual({ kind: "building", id: 0, at: [-96.731, 43.551] });
    expect(live.pickAt({ x: p0.x + 200, y: p0.y })).toBeNull();
    live.setCurrent(1);
    live.setOpen(0);
    expect(map.layers.get(LIVE_IDS.cur).filter).toEqual(["==", ["id"], 1]);
    expect(map.layers.get(LIVE_IDS.open).filter).toEqual(["==", ["id"], 0]);
    live.setCurrent(null);
    expect(map.layers.get(LIVE_IDS.cur).filter).toEqual(["==", ["id"], -1]);
  });

  it("passes taps to onTap only while Select is the tool", async () => {
    const taps: any[] = [];
    const { live, map } = make({ onTap: (t) => taps.push(t) });
    map.fire("load");
    map.fire("click", { lngLat: { lng: -96.73, lat: 43.55 }, point: { x: 1, y: 2 } });
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ at: [-96.73, 43.55], px: { x: 1, y: 2 }, band: 1 });
    live.setTool("measure-distance");
    await flush();
    map.fire("click", { lngLat: { lng: -96.73, lat: 43.55 }, point: { x: 1, y: 2 } });
    expect(taps).toHaveLength(1);
  });

  it("eases to a band's entry zoom round a point, and shows the position mark", () => {
    const { live, map } = make();
    map.fire("load");
    live.easeToBand(1, [-96.7, 43.5]);
    expect(map.eased.at(-1)).toMatchObject({ zoom: 14, center: [-96.7, 43.5] });
    live.showMe([-96.71, 43.52]);
    const me = FakeMarker.all.at(-1)!;
    expect(me.element.className).toBe("kit-mark sv-f pg-me");
    expect(me.element.attrs["aria-label"]).toBe("Your position. Shown, never stored or sent");
    live.showMe(null);
    expect(me.added).toBe(false);
  });

  it("makes the hatch in code: slate diagonals on clear", () => {
    const h = hatchPattern(8);
    expect(h.width).toBe(8);
    expect(h.data).toHaveLength(8 * 8 * 4);
    expect([...h.data.slice(0, 4)]).toEqual([0x47, 0x55, 0x69, 150]);
    expect(h.data[(0 * 8 + 4) * 4 + 3]).toBe(0);
  });
});

describe("drawing tools on terra-draw (the spike's rules)", () => {
  const p1: Position = [-96.73, 43.55];
  const p2: Position = [-96.72, 43.55];
  const p3: Position = [-96.72, 43.56];

  it("maps the tools to terra-draw modes, Select to static, and never uses the marker mode", () => {
    expect(TERRA_DRAW_MODE).toEqual({ select: "static", "measure-distance": "linestring", "measure-area": "polygon", lasso: "freehand", territory: "polygon", pin: "point" });
  });

  it("creates terra-draw after the map's load, on the first drawing tool, with the spike's options", async () => {
    const { live, map } = make();
    live.setTool("measure-distance");
    await flush();
    expect(FakeTerraDraw.last).toBeNull();
    map.fire("load");
    await flush();
    const td = FakeTerraDraw.last!;
    expect(td).not.toBeNull();
    expect(td.options.adapter.options).toMatchObject({ map, coordinatePrecision: 9 });
    expect(modeOptions.map((m) => m[0])).toEqual(["linestring", "polygon", "freehand", "point"]);
    expect(modeOptions.find((m) => m[0] === "freehand")![1]).toMatchObject({ drawInteraction: "click-drag", autoCloseTimeout: 0 });
    // The closing distance is given, so the engine's guards use terra-draw's own.
    expect(CLOSE_PX).toBe(40);
    for (const name of ["linestring", "polygon"]) expect(modeOptions.find((m) => m[0] === name)![1]).toMatchObject({ pointerDistance: 40 });
    // Undo while drawing only: no session level, which would keep every finished shape for the map's life.
    expect(Object.keys(td.options.undoRedo)).toEqual(["modeLevel"]);
    expect(td.options.undoRedo.modeLevel.constructor.name).toBe("ModeUndoRedo");
    expect(td.calls).toEqual(["start", "setMode:static", "clear", "setMode:linestring"]);
    live.setTool("select");
    expect(td.calls.slice(-2)).toEqual(["setMode:static", "clear"]);
    expect(td.modeName).toBe("static");
  });

  it("keeps the lasso in terra-draw's static mode on a coarse pointer, and every other tool as it is (MT5, P10)", () => {
    expect(drawModeFor("lasso", true)).toBe("static");
    expect(drawModeFor("lasso", false)).toBe("freehand");
    for (const t of ["select", "measure-distance", "measure-area", "territory", "pin"] as const) {
      expect(drawModeFor(t, true)).toBe(TERRA_DRAW_MODE[t]);
      expect(drawModeFor(t, false)).toBe(TERRA_DRAW_MODE[t]);
    }
  });

  it("takes a finger's lasso as tapped corners only: no freehand drag, a drag pans, double-tap zoom off (MT5)", async () => {
    const { live, map, events } = make({ coarse: true });
    map.fire("load");
    live.setTool("lasso");
    await flush();
    // terra-draw is not even loaded for it: the map keeps every one-finger drag, so a drag pans.
    expect(FakeTerraDraw.last).toBeNull();
    expect(map.doubleClickZoom.enabled).toBe(false);
    expect(map.boxZoom.enabled).toBe(false);
    const q1: Position = [-96.73, 43.55];
    const q2: Position = [-96.72, 43.55];
    const q3: Position = [-96.72, 43.56];
    for (const at of [q1, q2, q3]) click(map, at);
    expect(events).toEqual([q1, q2, q3].map((at) => ({ type: "tap", at })));
    // A tap on the first corner closes it.
    click(map, [q1[0] + px(10), q1[1]]);
    expect(events.at(-1)).toEqual({ type: "finish" });
    const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "lasso" }));
    expect(state).toMatchObject({ tool: "lasso", points: [q1, q2, q3], done: true, problem: null });
    // Another tool turns double-tap zoom back on (its own terra-draw mode then sets it).
    live.setTool("select");
    expect(map.doubleClickZoom.enabled).toBe(true);
  });

  it("stays static for a finger's lasso after another tool has loaded terra-draw, and ignores a freehand finish", async () => {
    const { live, map, events } = make({ coarse: true });
    map.fire("load");
    live.setTool("measure-area");
    await flush();
    const td = FakeTerraDraw.last!;
    expect(td.modeName).toBe("polygon");
    live.setTool("lasso");
    await flush();
    expect(td.modeName).toBe("static");
    expect(map.doubleClickZoom.enabled).toBe(false);
    const ring: Position[] = [[-96.73, 43.55], [-96.72, 43.55], [-96.72, 43.56], [-96.73, 43.55]];
    td.finish({ id: "f", geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "freehand" } }, "freehand");
    expect(events).toEqual([]);
    live.setTool("measure-distance");
    await flush();
    expect(td.modeName).toBe("linestring");
    expect(map.doubleClickZoom.enabled).toBe(true);
  });

  it("keeps the mouse's freehand lasso and double-click zoom with a fine pointer", async () => {
    const { live, map } = make();
    map.fire("load");
    live.setTool("lasso");
    await flush();
    expect(FakeTerraDraw.last!.modeName).toBe("freehand");
    expect(map.doubleClickZoom.enabled).toBe(true);
  });

  it("pans by pixels over 200 ms, or over the time given (0 jumps)", () => {
    const { live, map } = make();
    live.panBy(10, 20);
    live.panBy(0, 82, 250);
    live.panBy(0, 82, 0);
    expect(map.pans).toEqual([
      { offset: [10, 20], options: { duration: 200 } },
      { offset: [0, 82], options: { duration: 250 } },
      { offset: [0, 82], options: { duration: 0 } },
    ]);
  });

  it("turns box zoom off while the lasso is active", async () => {
    const { live, map } = make();
    map.fire("load");
    live.setTool("lasso");
    await flush();
    expect(map.boxZoom.enabled).toBe(false);
    expect(FakeTerraDraw.last!.modeName).toBe("freehand");
    live.setTool("select");
    expect(map.boxZoom.enabled).toBe(true);
  });

  it("sends a drawn line to the reducer: a tap per corner as terra-draw commits it, then finish", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.state = "drawing";
    // terra-draw's line carries the pointer's position last while drawing.
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, [-96.725, 43.55]] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.state = "started";
    td.finish({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2] }, properties: { mode: "linestring" } }, "linestring");
    expect(events).toEqual([{ type: "tap", at: p1 }, { type: "tap", at: p2 }, { type: "finish" }]);
    const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "measure-distance" }));
    expect(state).toMatchObject({ tool: "measure-distance", points: [p1, p2], done: true, problem: null });
  });

  it("drops the stray one-point line a double-click on a corner starts", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.finish({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2] }, properties: { mode: "linestring" } }, "linestring");
    const before = events.length;
    td.change({ id: "b", geometry: { type: "LineString", coordinates: [p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
    expect(events.length).toBe(before);
    await flush();
    expect(td.calls.slice(-2)).toEqual(["setMode:static", "setMode:linestring"]);
  });

  it("drops the stray a double-click starts a few pixels off the corner, and keeps the finished line", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.finish({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2] }, properties: { mode: "linestring" } }, "linestring");
    const before = events.length;
    // The first click closed the line within terra-draw's 40 px; the second starts a stray where the pointer is.
    for (const [id, off] of [["b", 5], ["c", 35], ["d", 55]] as const) {
      const at: Position = [p2[0] + px(off), p2[1] - px(3)];
      td.change({ id, geometry: { type: "LineString", coordinates: [at, at] }, properties: { mode: "linestring", currentlyDrawing: true } });
    }
    expect(events.length).toBe(before);
    await flush();
    expect(td.store.has("a")).toBe(true);
    expect(td.calls).not.toContain("remove:a");
    const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "measure-distance" }));
    expect(state).toMatchObject({ points: [p1, p2], done: true });
  });

  it("drops a polygon's stray near its first corner, and takes a shape started after the double-click window", async () => {
    const clock = vi.spyOn(performance, "now");
    clock.mockReturnValue(1_000);
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-area");
    await flush();
    const td = FakeTerraDraw.last!;
    const poly = (id: string, ring: Position[], drawing: boolean, n?: number) => ({ id, geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "polygon", ...(drawing ? { currentlyDrawing: true, committedCoordinateCount: n } : {}) } });
    td.change(poly("a", [p1, p1, p1, p1], true, 1));
    td.change(poly("a", [p1, p2, p2, p1], true, 2));
    td.change(poly("a", [p1, p2, p3, p3, p1], true, 3));
    td.finish(poly("a", [p1, p2, p3, p1], false), "polygon");
    const n = events.length;
    const nearFirst: Position = [p1[0] + px(12), p1[1] + px(9)];
    clock.mockReturnValue(1_300);
    td.change(poly("s", [nearFirst, nearFirst, nearFirst, nearFirst], true, 1));
    expect(events.length).toBe(n);
    await flush();
    expect(td.store.has("a")).toBe(true);
    // Well after a double-click could end, a shape started in the same place is a new shape.
    clock.mockReturnValue(2_000);
    td.change(poly("t", [nearFirst, nearFirst, nearFirst, nearFirst], true, 1));
    expect(events.slice(n)).toEqual([{ type: "escape" }, { type: "tap", at: nearFirst }]);
    clock.mockRestore();
  });

  it("keeps the corners in the order placed when terra-draw turns a clockwise ring round, so Undo corner removes the last", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-area");
    await flush();
    const td = FakeTerraDraw.last!;
    const a: Position = [-96.73, 43.55];
    const b: Position = [-96.73, 43.56];
    const c: Position = [-96.72, 43.56];
    const d: Position = [-96.72, 43.55];
    const poly = (id: string, ring: Position[], drawing: boolean, n?: number) => ({ id, geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "polygon", ...(drawing ? { currentlyDrawing: true, committedCoordinateCount: n } : {}) } });
    td.state = "drawing";
    td.change(poly("s", [a, a, a, a], true, 1));
    td.change(poly("s", [a, b, b, a], true, 2));
    td.change(poly("s", [a, b, c, c, a], true, 3));
    td.change(poly("s", [a, b, c, d, d, a], true, 4));
    td.state = "started";
    // terra-draw's close(): the live point goes, then ensureRightHandRule reverses the clockwise ring.
    td.finish(poly("s", [a, d, c, b, a], false), "polygon");
    expect(events).toEqual([{ type: "tap", at: a }, { type: "tap", at: b }, { type: "tap", at: c }, { type: "tap", at: d }, { type: "finish" }]);
    live.drawUndo();
    // Reopened: the engine holds the corners left, in the order placed (terra-draw's finished feature goes).
    expect(td.store.has("s")).toBe(false);
    expect(map.sources.get(LIVE_IDS.lasso).data.features.filter((f: any) => f.properties.role === "corner").map((f: any) => f.geometry.coordinates)).toEqual([a, b, c]);
    const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "measure-area" }));
    expect(state).toMatchObject({ points: [a, b, c], done: false });
    expect(isReversedRing([a, d, c, b], [a, b, c, d])).toBe(true);
    expect(isReversedRing([a, b, c, d], [a, b, c, d])).toBe(false);
    expect(isReversedRing([b, a, d, c], [a, b, c, d])).toBe(false);
  });

  it("starts the reducer afresh when a new shape begins, and keeps one shape at a time", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-area");
    await flush();
    const td = FakeTerraDraw.last!;
    const poly = (id: string, ring: Position[], drawing: boolean, n?: number) => ({ id, geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "polygon", ...(drawing ? { currentlyDrawing: true, committedCoordinateCount: n } : {}) } });
    td.change(poly("a", [p1, p1, p1, p1], true, 1));
    td.change(poly("a", [p1, p2, p2, p1], true, 2));
    td.change(poly("a", [p1, p2, p3, p3, p1], true, 3));
    td.finish(poly("a", [p1, p2, p3, p1], false), "polygon");
    expect(events).toEqual([{ type: "tap", at: p1 }, { type: "tap", at: p2 }, { type: "tap", at: p3 }, { type: "finish" }]);
    events.length = 0;
    // A new shape well away from the first one's corners, so it is not a double-click's stray.
    const q: Position = [-96.6, 43.6];
    td.change(poly("b", [q, q, q, q], true, 1));
    expect(events).toEqual([{ type: "escape" }, { type: "tap", at: q }]);
    await flush();
    expect(td.store.has("a")).toBe(false);
    expect(td.store.has("b")).toBe(true);
  });

  it("finishes a line from the rail's Finish (or Enter) by replacing the drawing with a finished shape", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.state = "drawing";
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p3] }, properties: { mode: "linestring", currentlyDrawing: true } });
    live.drawFinish();
    expect(events).toEqual([{ type: "tap", at: p1 }, { type: "tap", at: p2 }, { type: "finish" }]);
    expect(td.calls.slice(-2)).toEqual(["setMode:static", "setMode:linestring"]);
    expect(td.store.get("added-1")).toMatchObject({ geometry: { type: "LineString", coordinates: [p1, p2] }, properties: { mode: "linestring" } });
  });

  it("drops the shape with Cancel (Esc), then the tool", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
    live.drawCancel();
    expect(td.calls.slice(-3)).toEqual(["setMode:static", "clear", "setMode:linestring"]);
    let state = toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "measure-distance" });
    state = events.reduce(toolReducer, state);
    expect(state).toMatchObject({ tool: "measure-distance", points: [] });
    live.drawCancel();
    state = toolReducer(state, events.at(-1)!);
    expect(state.tool).toBe("select");
  });

  it("undoes a corner of a finished shape and reopens it", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("measure-distance");
    await flush();
    const td = FakeTerraDraw.last!;
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p3, p3] }, properties: { mode: "linestring", currentlyDrawing: true } });
    td.finish({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p3] }, properties: { mode: "linestring" } }, "linestring");
    live.drawUndo();
    expect(events.at(-1)).toEqual({ type: "undo" });
    // terra-draw cannot go on drawing a finished line: its feature goes, it waits in static mode, and the engine draws
    // the corners left and holds double-tap zoom off, so a double-tap closes the line and never zooms.
    expect(td.store.has("a")).toBe(false);
    expect(td.modeName).toBe("static");
    expect(map.doubleClickZoom.enabled).toBe(false);
    expect(map.sources.get(LIVE_IDS.lasso).data.features.map((f: any) => f.geometry.type)).toEqual(["Point", "Point", "LineString"]);
    const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "measure-distance" }));
    expect(state).toMatchObject({ points: [p1, p2], done: false });
  });

  describe("a finished shape that Undo corner reopened (MT5's check: the next tap lost every corner)", () => {
    const a: Position = [-96.73, 43.55];
    const b: Position = [-96.73, 43.56];
    const c: Position = [-96.72, 43.56];
    const d: Position = [-96.72, 43.55];
    const poly = (id: string, ring: Position[], drawing: boolean, n?: number) => ({ id, geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "polygon", ...(drawing ? { currentlyDrawing: true, committedCoordinateCount: n } : {}) } });
    const reduce = (events: ToolEvent[], tool: Tool) => events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool }));
    async function finishedArea() {
      const made = make();
      made.map.fire("load");
      made.live.setTool("measure-area");
      await flush();
      const td = FakeTerraDraw.last!;
      td.state = "drawing";
      td.change(poly("s", [a, a, a, a], true, 1));
      td.change(poly("s", [a, b, b, a], true, 2));
      td.change(poly("s", [a, b, c, c, a], true, 3));
      td.state = "started";
      td.finish(poly("s", [a, b, c, a], false), "polygon");
      return { ...made, td };
    }

    it("finish, Undo corner, a tap: three corners and a reading, then Finish closes it", async () => {
      const { live, map, events, td } = await finishedArea();
      expect(reduce(events, "measure-area")).toMatchObject({ points: [a, b, c], done: true });
      live.drawUndo();
      expect(reduce(events, "measure-area")).toMatchObject({ points: [a, b], done: false });
      // The tap terra-draw would have taken as a new shape's first corner is the reopened shape's third.
      click(map, d);
      const state = reduce(events, "measure-area");
      expect(state).toMatchObject({ points: [a, b, d], done: false, problem: null });
      expect(measureReadout("measure-area", state.points)).not.toBeNull();
      expect(td.store.size).toBe(0);
      expect(map.sources.get(LIVE_IDS.lasso).data.features.filter((f: any) => f.properties.role === "corner")).toHaveLength(3);
      live.drawFinish();
      expect(reduce(events, "measure-area")).toMatchObject({ points: [a, b, d], done: true, problem: null });
    });

    it("closes on a double-tap's second tap or near the first corner, as terra-draw does, and a tap after it starts a new shape", async () => {
      const { live, map, events } = await finishedArea();
      live.drawUndo();
      click(map, d);
      // The second tap of a double-tap on the last corner closes the shape: no doubled corner.
      click(map, [d[0] + px(3), d[1] + px(2)]);
      expect(reduce(events, "measure-area")).toMatchObject({ points: [a, b, d], done: true });
      // A tap well away, after the double-tap's window: a new shape with one corner.
      const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 5_000);
      const far: Position = [-96.6, 43.6];
      click(map, far);
      expect(reduce(events, "measure-area")).toMatchObject({ points: [far], done: false });
      // Back to three corners, then a tap near the first closes it.
      click(map, b);
      click(map, c);
      click(map, [far[0] + px(10), far[1]]);
      expect(reduce(events, "measure-area")).toMatchObject({ points: [far, b, c], done: true });
      clock.mockRestore();
    });

    it("gives the shape back to terra-draw on Cancel, on a new tool and when the screen has used it", async () => {
      for (const end of ["cancel", "tool", "consumed"] as const) {
        const { live, map, events, td } = await finishedArea();
        live.drawUndo();
        expect(map.doubleClickZoom.enabled).toBe(false);
        if (end === "cancel") live.drawCancel();
        else if (end === "tool") live.setTool("territory");
        else live.clearDrawing();
        await flush();
        expect(td.modeName, end).toBe("polygon");
        expect(map.doubleClickZoom.enabled, end).toBe(true);
        expect(map.sources.get(LIVE_IDS.lasso).data.features, end).toEqual([]);
        // terra-draw takes the next shape again: a click on the map is no longer the engine's.
        const n = events.length;
        click(map, d);
        expect(events.length, end).toBe(n);
      }
    });

    it("reopens a line the same way: two corners make a distance again", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("measure-distance");
      await flush();
      const td = FakeTerraDraw.last!;
      td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p1] }, properties: { mode: "linestring", currentlyDrawing: true } });
      td.change({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2, p2] }, properties: { mode: "linestring", currentlyDrawing: true } });
      td.finish({ id: "a", geometry: { type: "LineString", coordinates: [p1, p2] }, properties: { mode: "linestring" } }, "linestring");
      live.drawUndo();
      click(map, p3);
      const state = reduce(events, "measure-distance");
      expect(state).toMatchObject({ points: [p1, p3], done: false });
      expect(measureReadout("measure-distance", state.points)?.label).toBe("Distance");
      live.drawUndo();
      live.drawUndo();
      expect(reduce(events, "measure-distance").points).toEqual([]);
      click(map, p2);
      expect(reduce(events, "measure-distance").points).toEqual([p2]);
    });
  });

  it("sends a lasso as one drag and a note pin as one tap", async () => {
    const { live, map, events } = make();
    map.fire("load");
    live.setTool("lasso");
    await flush();
    const td = FakeTerraDraw.last!;
    const ring: Position[] = [p1, p2, p3, [-96.73, 43.56], p1];
    td.change({ id: "f", geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "freehand", currentlyDrawing: true } });
    expect(events).toEqual([]);
    td.finish({ id: "f", geometry: { type: "Polygon", coordinates: [ring] }, properties: { mode: "freehand" } }, "freehand");
    expect(events).toEqual([{ type: "drag", path: ring.slice(0, -1) }]);
    live.setTool("pin");
    await flush();
    td.finish({ id: "p", geometry: { type: "Point", coordinates: p2 }, properties: { mode: "point" } }, "point");
    expect(events.at(-1)).toEqual({ type: "tap", at: p2 });
  });

  describe("the lasso's tapped corners (T17: 'or tap corners and double-tap')", () => {
    const q1: Position = [-96.73, 43.55];
    const q2: Position = [-96.72, 43.55];
    const q3: Position = [-96.72, 43.56];
    const q4: Position = [-96.73, 43.56];
    const lassoData = (m: FakeMap) => m.sources.get(LIVE_IDS.lasso).data;
    const reduce = (events: ToolEvent[]) => events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "lasso" }));

    it("adds a corner per tap, draws it, and closes on a double-tap's second tap", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      for (const at of [q1, q2, q3]) click(map, at);
      expect(events).toEqual([q1, q2, q3].map((at) => ({ type: "tap", at })));
      expect(lassoData(map).features.filter((f: any) => f.properties.role === "corner")).toHaveLength(3);
      // A double-tap on the last spot: the first tap adds the corner, the second, a few pixels off, closes the lasso.
      click(map, q4);
      click(map, [q4[0] + px(3), q4[1] - px(2)]);
      expect(events.slice(3)).toEqual([{ type: "tap", at: q4 }, { type: "finish" }]);
      expect(reduce(events)).toMatchObject({ tool: "lasso", points: [q1, q2, q3, q4], done: true, problem: null });
      expect(lassoData(map).features.some((f: any) => f.geometry.type === "Polygon")).toBe(true);
      expect(map.layers.get(LIVE_IDS.lassoFill)).toMatchObject({ type: "fill", paint: { "fill-color": "#2E6BFF", "fill-opacity": 0.1 } });
    });

    it("closes on a tap near the first corner, and drops a double-click's stray after it", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      for (const at of [q1, q2, q3]) click(map, at);
      click(map, [q1[0] + px(20), q1[1]]);
      click(map, [q1[0] + px(24), q1[1] + px(4)]);
      expect(events.slice(3)).toEqual([{ type: "finish" }]);
      expect(reduce(events)).toMatchObject({ points: [q1, q2, q3], done: true });
    });

    it("finishes with Enter, undoes a corner, and starts a new lasso with a tap away from the last", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      for (const at of [q1, q2, q3, q4]) click(map, at);
      live.drawUndo();
      expect(lassoData(map).features.filter((f: any) => f.properties.role === "corner")).toHaveLength(3);
      live.drawFinish();
      expect(reduce(events)).toMatchObject({ points: [q1, q2, q3], done: true });
      const far: Position = [-96.6, 43.6];
      click(map, far);
      expect(events.at(-1)).toEqual({ type: "tap", at: far });
      expect(reduce(events)).toMatchObject({ points: [far], done: false });
      live.drawCancel();
      expect(lassoData(map).features).toEqual([]);
    });

    it("lets a drag replace tapped corners, and drops the scrap a tap's jitter makes in freehand mode", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      const td = FakeTerraDraw.last!;
      click(map, q1);
      // A tap with 2 px of jitter: terra-draw starts a freehand drag of a few points; the click above is the corner.
      const jitter: Position[] = [q1, [q1[0] + px(1), q1[1]], [q1[0] + px(2), q1[1] + px(1)], q1];
      td.finish({ id: "j", geometry: { type: "Polygon", coordinates: [jitter] }, properties: { mode: "freehand" } }, "freehand");
      expect(events).toEqual([{ type: "tap", at: q1 }]);
      await flush();
      expect(td.store.has("j")).toBe(false);
      // A real drag: it replaces the tapped corner, and the engine's own drawing clears.
      const path: Position[] = [q1, q2, [-96.715, 43.555], q3, q4, q1];
      td.finish({ id: "f", geometry: { type: "Polygon", coordinates: [path] }, properties: { mode: "freehand" } }, "freehand");
      expect(events.at(-1)).toEqual({ type: "drag", path: path.slice(0, -1) });
      expect(lassoData(map).features ?? []).toEqual([]);
      expect(reduce(events)).toMatchObject({ done: true, points: simplify(path.slice(0, -1), LASSO_TOLERANCE_M) });
    });

    it("keeps a dragged lasso when the drag closes where it began and MapLibre also sends a click", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      const td = FakeTerraDraw.last!;
      // terra-draw adds no point near the first, so the path ends 100 px from where the drag began and was released.
      const path: Position[] = [q1, q2, q3, q4, q1];
      td.finish({ id: "f", geometry: { type: "Polygon", coordinates: [path] }, properties: { mode: "freehand" } }, "freehand");
      // The click MapLibre sends on the release, 1 px from the press: it belongs to the drag.
      click(map, [q1[0] + px(1), q1[1]]);
      expect(events).toEqual([{ type: "drag", path: path.slice(0, -1) }]);
      expect(reduce(events)).toMatchObject({ done: true });
      expect(td.store.has("f")).toBe(true);
      // A later tap starts a new lasso as before.
      click(map, [-96.6, 43.6]);
      expect(events.at(-1)).toEqual({ type: "tap", at: [-96.6, 43.6] });
    });

    it("undoes a corner of a dragged lasso as the reducer does, and draws the rest itself", async () => {
      const { live, map, events } = make();
      map.fire("load");
      live.setTool("lasso");
      await flush();
      const td = FakeTerraDraw.last!;
      const path: Position[] = [q1, q2, q3, q4, q1];
      td.finish({ id: "f", geometry: { type: "Polygon", coordinates: [path] }, properties: { mode: "freehand" } }, "freehand");
      live.drawUndo();
      expect(td.store.has("f")).toBe(false);
      const state = reduce(events);
      expect(state).toMatchObject({ done: false });
      const corners = lassoData(map).features.filter((f: any) => f.properties.role === "corner").map((f: any) => f.geometry.coordinates);
      expect(corners).toEqual(state.points);
      // A tap adds to it; Finish closes it again.
      const more: Position = [-96.725, 43.565];
      click(map, more);
      live.drawFinish();
      expect(reduce(events)).toMatchObject({ points: [...state.points, more], done: true });
    });
  });

  it("ignores terra-draw's guidance points", () => {
    const corner = { geometry: { type: "Point" }, properties: { coordinatePoint: true } };
    const pin = { geometry: { type: "Point" }, properties: { mode: "point" } };
    expect(isGuidanceFeature(corner)).toBe(true);
    expect(isGuidanceFeature(pin)).toBe(false);
    expect(shapesOf([corner, pin])).toEqual([pin]);
    expect(committedPositions({ geometry: { type: "Polygon", coordinates: [[p1, p2, p3, p3, p1]] }, properties: { currentlyDrawing: true, committedCoordinateCount: 3 } })).toEqual([p1, p2, p3]);
    expect(committedPositions({ geometry: { type: "LineString", coordinates: [p1, p2, p3] }, properties: { currentlyDrawing: true } })).toEqual([p1, p2]);
  });

  it("turns drawing off with static before it stops terra-draw, then removes the map", async () => {
    const { live, map } = make();
    map.fire("load");
    live.setTool("territory");
    await flush();
    const td = FakeTerraDraw.last!;
    live.destroy();
    expect(td.calls.slice(-2)).toEqual(["setMode:static", "stop"]);
    expect(map.removed).toBe(true);
  });

  it("reports a terra-draw that cannot load through onDrawFail, and the map keeps working", async () => {
    const drawFail = vi.fn();
    const { live, map, failures } = make({ terraDraw: () => Promise.reject(new Error("blocked")), onDrawFail: drawFail });
    map.fire("load");
    live.setTool("measure-area");
    await flush();
    expect(drawFail).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([]);
  });
});

describe("shared map modules hold no live map address", () => {
  const ROOT = path.resolve(__dirname, "../..");
  const SHARED = ["pack", "zoom-bands", "storm-day", "credits", "rail", "live-map", "flight"].map((n) => `app/map/${n}.ts`);
  const LIVE = /(?:openfreemap-liberty\.json|\/rooftec-style(?:\.ts)?|\/aerial(?:\.ts)?|\/credits-live(?:\.ts)?|MapView)$/;

  function importsOf(file: string): string[] {
    const text = readFileSync(path.join(ROOT, file), "utf8");
    const out: string[] = [];
    for (const m of text.matchAll(/\b(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1] ?? m[2] ?? "");
    return out;
  }

  it("imports none of rooftec-style, openfreemap-liberty.json, aerial.ts, credits-live.ts or MapView, directly or through app/map", () => {
    const seen = new Set<string>();
    const queue = [...SHARED];
    const hits: string[] = [];
    while (queue.length) {
      const file = queue.shift()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const s of importsOf(file)) {
        if (!s.startsWith(".")) continue;
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), s));
        if (LIVE.test(target)) hits.push(`${file}: ${s}`);
        else queue.push(`${target}.ts`);
      }
    }
    expect(hits).toEqual([]);
    expect(seen.size).toBeGreaterThan(SHARED.length);
  });

  it("names no outside address, the credit lines included", () => {
    for (const file of SHARED) expect(readFileSync(path.join(ROOT, file), "utf8"), file).not.toMatch(/https?:\/\//);
    // The live links are in credits-live.ts, which only the AWS app imports.
    expect(readFileSync(path.join(ROOT, "app/map/credits-live.ts"), "utf8")).toMatch(/https:\/\//);
  });

  it("keeps the flight words where aerial.ts re-exports them", () => {
    expect(aerial.readPhotoName).toBe(flight.readPhotoName);
    expect(aerial.readPhotoAnswer).toBe(flight.readPhotoAnswer);
    expect(aerial.flightWords).toBe(flight.flightWords);
    expect(readFileSync(path.join(ROOT, "app/map/flight.ts"), "utf8")).not.toMatch(/imagery\.|https?:/);
  });
});
