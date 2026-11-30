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
import { CLOSE_PX, committedPositions, createLiveMap, drawModeFor, hatchPattern, isGuidanceFeature, isReversedRing, LIVE_IDS, MARK_MOVE_RADII, markClearOf, opportunityBadge, oppReachPx, PIN_BUBBLE_PAD_PX, PIN_HALF, placeMark, RAIL_MOVE_RADII, shapesOf, tagSide, TERRA_DRAW_MODE, type JobPinOnMap, type LiveMapOptions } from "../../app/map/live-map";
import { opportunityFeatures } from "../../app/map/layers";
import { decodeBuildings, encodeBuildings } from "../../app/map/pack";
import { simplify } from "../../app/map/geometry";
import { outlookFeatures, radarBandCells, type StormPoint } from "../../app/map/storm-day";
import { measureReadout } from "../../app/map/rail";
import { INITIAL_TOOL_STATE, LASSO_TOLERANCE_M, lassoGesture, toolReducer, type Tool, type ToolEvent } from "../../app/map/tools";

// ---- Fakes --------------------------------------------------------------------------------------------------------

class FakeElement {
  attrs: Record<string, string> = {};
  /** classList over className, as the DOM's. */
  classList = {
    toggle: (c: string, on?: boolean) => {
      const set = new Set(this.className.split(" ").filter(Boolean));
      const want = on ?? !set.has(c);
      if (want) set.add(c);
      else set.delete(c);
      this.className = [...set].join(" ");
      return want;
    },
    add: (c: string) => void this.classList.toggle(c, true),
  };
  style: Record<string, string> = {};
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
  /** MapLibre's one-finger and mouse pan: `panned` counts the moves it took (the gesture helper below). */
  dragPan = { enabled: true, enable: () => (this.dragPan.enabled = true), disable: () => (this.dragPan.enabled = false) };
  panned = 0;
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
  fitted: any[] = [];
  fitBounds(b: unknown, o: unknown) {
    this.fitted.push([b, o]);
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
  /**
   * The canvas's own pointer listeners (terra-draw's adapter), as the real ones act: in freehand mode a press and a move
   * start a drag, which holds the map still (the adapter's setDraggability(false)), and the release finishes the path
   * as a lasso; in static mode nothing happens, so MapLibre takes the drag.
   */
  private path: Position[] | null = null;
  private dragging = false;
  pointer(type: string, at: Position) {
    if (this.modeName !== "freehand") return;
    if (type === "pointerdown") this.path = [at];
    else if (type === "pointermove" && this.path) {
      if (!this.dragging) {
        this.dragging = true;
        this.options.adapter.setDraggability(false);
      }
      this.path.push(at);
    } else if (type === "pointerup" && this.path) {
      const path = this.path;
      const was = this.dragging;
      this.path = null;
      this.dragging = false;
      if (!was) return;
      this.options.adapter.setDraggability(true);
      this.finish({ id: `fh-${++this.added}`, geometry: { type: "Polygon", coordinates: [[...path, path[0]]] }, properties: { mode: "freehand" } }, "freehand");
    }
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
  adapter: {
    TerraDrawMapLibreGLAdapter: class {
      /** setDraggability's calls: false holds the map still for a freehand drag, true lets it pan again. */
      draggability: boolean[] = [];
      constructor(public options: any) {}
      setDraggability(on: boolean) {
        this.draggability.push(on);
        if (on) this.options.map.dragPan.enable();
        else this.options.map.dragPan.disable();
      }
    },
  },
};

/**
 * A map container that sends a pointer's events as a browser does: its own capture listeners first (the engine's), then
 * the canvas's (terra-draw's), then MapLibre's pan, which moves the map while its drag pan is on.
 */
function fakeContainer(width = 800, height = 600) {
  const capture: Record<string, Array<(e: unknown) => void>> = {};
  return {
    ownerDocument: fakeDocument,
    clientWidth: width,
    clientHeight: height,
    capture,
    addEventListener(type: string, fn: (e: unknown) => void, cap?: boolean) {
      if (cap) (capture[type] ??= []).push(fn);
    },
    removeEventListener(type: string, fn: (e: unknown) => void, cap?: boolean) {
      if (cap) capture[type] = (capture[type] ?? []).filter((f) => f !== fn);
    },
  };
}
/** One pointer's press, drag along `path` and release on the map. */
function gesture(c: ReturnType<typeof fakeContainer>, m: FakeMap, pointerType: "touch" | "mouse" | "pen", path: Position[]) {
  const send = (type: string, at: Position) => {
    for (const fn of c.capture[type] ?? []) fn({ type, pointerType, isPrimary: true });
    FakeTerraDraw.last?.pointer(type, at);
    if (type === "pointermove" && m.dragPan.enabled) m.panned++;
  };
  send("pointerdown", path[0]!);
  for (const at of path.slice(1)) send("pointermove", at);
  send("pointerup", path[path.length - 1]!);
}
/** A loop of positions round a point, about 100 px across on the fake map. */
const loop = (c: Position): Position[] => Array.from({ length: 12 }, (_, i) => [c[0] + 0.005 * Math.cos((i * Math.PI) / 6), c[1] + 0.005 * Math.sin((i * Math.PI) / 6)] as Position);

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
    // A cell a chosen day leaves unknown (its features name the days) is cross-hatched, apart from the outside hatch.
    expect(map.layers.get(LIVE_IDS.noCoverageFill).paint["fill-pattern"]).toEqual(["case", ["has", "days"], LIVE_IDS.crossHatch, LIVE_IDS.hatch]);
    expect(map.layers.get(LIVE_IDS.storedOutside).paint["fill-pattern"]).toBe(LIVE_IDS.hatch);
    expect(map.images.has(LIVE_IDS.hatch)).toBe(true);
    expect(map.images.has(LIVE_IDS.crossHatch)).toBe(true);
    // S2: the edges between days of origin, and the day names on the cross-hatch.
    expect(map.layers.get(LIVE_IDS.radarDayEdgeLine)).toMatchObject({ type: "line", source: LIVE_IDS.radarDayEdge, paint: { "line-color": "#475569", "line-width": 1 } });
    expect(map.layers.get(LIVE_IDS.noCoverageDays)).toMatchObject({ type: "symbol", source: LIVE_IDS.noCoverage, filter: ["has", "dayTag"] });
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

  it("gives the view as the padded open part of the map, where the filled Maps page floats its panels (UX review 1)", () => {
    const { map, views } = make();
    map.fire("load");
    // No padding (every layout but the filled page): MapLibre's own bounds, as before.
    expect(views.at(-1).bounds).toEqual({ west: -96.76, south: 43.53, east: -96.7, north: 43.57 });
    // The filled page pads the map (its list and rail at the left, the header at the top): what lies under them is not
    // "in the map area" for the status line's counts or "Only the leads in the map view".
    Object.assign(map, { getPadding: () => ({ top: 100, right: 0, bottom: 0, left: 200 }) });
    Object.assign(map.canvas, { clientWidth: 600, clientHeight: 400 });
    map.fire("moveend");
    const b = views.at(-1).bounds;
    expect(b.west).toBeCloseTo(-96.71, 9);
    expect(b.east).toBeCloseTo(-96.67, 9);
    expect(b.north).toBeCloseTo(43.54, 9);
    expect(b.south).toBeCloseTo(43.51, 9);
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

  it("labels each report mark with its storm day while several days are on (S2), and leaves one day as before", () => {
    const reports: StormPoint[] = [
      { id: "h1", kind: "hail", time: "2025-07-10T05:17:00Z", magnitude: 1.25, lat: 43.53, lon: -96.8, day: "2025-07-09" },
      { id: "w1", kind: "wind", time: "2025-08-06T03:08:00Z", magnitude: null, lat: 43.5, lon: -96.7, day: "2025-08-05" },
    ];
    const { live, map } = make();
    map.fire("load");
    live.setStormDay({ day: "2025-08-05", reports, radarGeo: null, tags: { "2025-07-09": "Jul 9", "2025-08-05": "Aug 5" } });
    const [h, w] = FakeMarker.all.slice(-2) as [FakeMarker, FakeMarker];
    expect(h.element.dataset.day).toBe("Jul 9");
    expect(w.element.dataset.day).toBe("Aug 5");
    // The storm day is named first; the time stays the report's own (it came in on Jul 10, after midnight).
    expect(h.element.attrs["aria-label"]).toBe("Hail report, storm day Wed Jul 9, 2025, 1.25 in reported, Thu Jul 10, 12:17 am. Open the report");
    expect(h.element.attrs.title).toBe("Hail report, storm day Wed Jul 9, 2025, 1.25 in reported, Thu Jul 10, 12:17 am");
    expect(w.element.attrs["aria-label"]).toBe("Wind report, storm day Tue Aug 5, 2025, speed unknown, Tue Aug 5, 10:08 pm. Open the report");
    live.setStormDay({ day: "2025-07-09", reports: [reports[0]!], radarGeo: null });
    const one = FakeMarker.all.at(-1) as FakeMarker;
    expect(one.element.dataset.day).toBeUndefined();
    expect(one.element.attrs.title).toBeUndefined();
    expect(one.element.attrs["aria-label"]).toBe("Hail report, 1.25 in reported, Thu Jul 10, 12:17 am. Open the report");
  });

  it("puts a mark's day tag above it where below it would meet a control or leave the box (S2)", () => {
    const box = { width: 800, height: 600 };
    const tag = { w: 40, h: 16 };
    const credits = { left: 500, top: 570, right: 800, bottom: 600 };
    // Clear below: under the mark, as drawn.
    expect(tagSide({ x: 300, y: 300 }, 12, tag, [credits], box)).toBe("below");
    // Below would meet the credit lines (the mark itself is clear of them): above.
    expect(tagSide({ x: 600, y: 540 }, 12, tag, [credits], box)).toBe("above");
    // Below would leave the box: above.
    expect(tagSide({ x: 100, y: 580 }, 12, tag, [], box)).toBe("above");
    // Neither way is clear: below, as drawn.
    expect(tagSide({ x: 600, y: 540 }, 12, tag, [credits, { left: 500, top: 480, right: 800, bottom: 515 }], box)).toBe("below");
    // The cross-hatch is its own pattern: both diagonals, apart from the single one outside.
    const one = hatchPattern(8), two = hatchPattern(8, true);
    const inked = (p: { data: Uint8Array }) => p.data.filter((_, i) => i % 4 === 3 && p.data[i]! > 0).length;
    expect(inked(two)).toBeGreaterThan(inked(one));
  });

  it("labels the radar bands with their day only where a band carries a dayTag, shown with the radar (S2)", () => {
    const { live, map } = make();
    map.fire("load");
    const layer = map.layers.get(LIVE_IDS.radarDays);
    expect(layer.source).toBe(LIVE_IDS.radar);
    expect(layer.filter).toEqual(["has", "dayTag"]);
    expect(layer.layout["text-field"]).toEqual(["get", "dayTag"]);
    const radarGeo = radarBandCells({ west: -96.8, north: 43.6, nx: 2, ny: 1, dlon: 0.01, dlat: 0.01, values: [30, 10] });
    live.setStormDay({ day: "2025-07-09", reports: [], radarGeo });
    expect(map.visible(LIVE_IDS.radarDays)).toBe(true);
    live.setLayers({ radar: false });
    expect(map.visible(LIVE_IDS.radarDays)).toBe(false);
  });

  it("keeps only the building points a filter keeps (S4): dots, the view's count and the arrow keys' list", () => {
    const { live, map, views } = make();
    map.fire("load");
    expect(map.sources.get(LIVE_IDS.index).data.features.map((f: { id: number }) => f.id)).toEqual([0, 1, 2]);
    live.setIndexMask(Uint8Array.from([0, 1, 1]));
    // Each kept point keeps its own index as its id.
    expect(map.sources.get(LIVE_IDS.index).data.features.map((f: { id: number }) => f.id)).toEqual([1, 2]);
    expect(live.pointsInView()).toEqual([1]);
    expect(views.at(-1).pointsInView).toBe(1);
    live.setIndexMask(null);
    expect(map.sources.get(LIVE_IDS.index).data.features).toHaveLength(3);
    expect(live.pointsInView()).toEqual([1, 0]);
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
    live.setStormDay({ day: "2025-07-09", reports: [at("w1", "wind", -96.7, 43.52), at("h1", "hail", -96.7, 43.52), at("h2", "hail", -96.5, 43.52), at("h3", "hail", -96.72, 43.549), at("h4", "hail", -96.71, 43.5468), at("h5", "hail", -96.7298, 43.548)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    // Two marks on one point: fanned out left and right, in id order, a mark's width apart.
    expect(m("h1").offset).toEqual([-14, 0]);
    expect(m("w1").offset).toEqual([14, 0]);
    // A mark near the foot of the cluster's band moves just below it, 22 px; one deeper under it 44 px, as K11 had it:
    // a screen that names no cap gets the rail's (RAIL_MOVE_RADII, 60 px with a mouse).
    expect(RAIL_MOVE_RADII).toBe(5);
    expect(m("h4").offset).toEqual([0, 22]);
    expect(m("h4").element.attrs.tabindex).toBeUndefined();
    expect(m("h3").offset).toEqual([0, 44]);
    expect(m("h3").element.attrs.tabindex).toBeUndefined();
    // A mark under the band at the box's left edge has no way down inside the box: K11's first rule carried it along the
    // band to its right end, 412 px off. Past the cap, it stays at its point, hidden (MT5's second check: a mark is a
    // real report at a real point).
    expect(m("h5").offset).toEqual([0, 0]);
    expect(m("h5").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("h5").element.style.visibility).toBe("hidden");
    // A mark outside the box keeps its place and is no Tab stop, left to the box's clip; the others stay in the tab order.
    expect(m("h2").offset).toEqual([0, 0]);
    expect(m("h2").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("h2").element.style.visibility).toBeUndefined();
    expect(m("h1").element.attrs.tabindex).toBeUndefined();
    expect(m("h1").element.style.visibility).toBeUndefined();
    // The phone's cap (a mark's width, MARK_MOVE_RADII): the 44 px move is past it, so that mark is hidden at its point.
    expect(MARK_MOVE_RADII).toBe(2);
    live.setKeepClear([{ left: 0, top: 0, right: 400, bottom: 40 }], { moveRadii: MARK_MOVE_RADII });
    expect(m("h3").offset).toEqual([0, 0]);
    expect(m("h3").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("h3").element.style.visibility).toBe("hidden");
    expect(m("h4").offset).toEqual([0, 22]);
    // With the band gone, the hidden marks show again, at their points (kept a radius inside the box's edge).
    live.setKeepClear([]);
    expect(m("h3").offset).toEqual([0, 2]);
    expect(m("h3").element.attrs.tabindex).toBeUndefined();
    expect(m("h3").element.style.visibility).toBe("");
    expect(m("h5").offset).toEqual([10, 0]);
    expect(m("h5").element.style.visibility).toBe("");
  });

  it("pins the desktop result of the keep-clear rule: the cluster above the rail, 8 px apart, a 12 px mark (K11, 2026-11-29)", () => {
    // The 1440 x 900 board: the map element 837 x 640, the cluster (8..498 x 8..44), the rail 8 px below it
    // (8..44 x 52..336) and the credit lines along the foot. Padded by 12 + 2, the cluster and the rail overlap.
    const cluster = { left: 8, top: 8, right: 498, bottom: 44 };
    const rail = { left: 8, top: 52, right: 44, bottom: 336 };
    const credits = { left: 0, top: 604, right: 837, bottom: 640 };
    const box = { width: 837, height: 640 };
    const clear = [cluster, rail, credits];
    // Beside the rail a mark moves at most RAIL_MOVE_RADII of its radius: 60 px (MT5's second check, until Carson decides).
    const place = (x: number, y: number) => placeMark({ x, y }, { x, y }, { clear, box, radius: 12, maxMove: RAIL_MOVE_RADII * 12 });
    // K11's first rule, out of each padded rectangle in turn (what the desktop did before MT5), for comparison.
    const firstRule = (x: number, y: number) => {
      for (const c of clear) {
        const l = c.left - 14, r = c.right + 14, t = c.top - 14, b = c.bottom + 14;
        if (!(x > l && x < r && y > t && y < b)) continue;
        const ways = ([[r, y, r - x], [l, y, x - l], [x, b, b - y], [x, t, y - t]] as Array<[number, number, number]>).filter(([u, v]) => u >= 12 && u <= 825 && v >= 12 && v <= 628).sort((u, v) => u[2] - v[2]);
        if (ways[0]) [x, y] = ways[0];
      }
      return { x, y };
    };
    // In the gap between the two: the first rule took it down out of the cluster to y 58, then up out of the rail to
    // y 38, back under the cluster. The nearest place clear of both is below the rail, 302 px away; that is past the
    // cap, so the mark stays at its point, hidden.
    expect(firstRule(26, 48)).toEqual({ x: 26, y: 38 });
    expect(markClearOf({ x: 26, y: 48 }, clear, box, 12)).toEqual({ x: 26, y: 350 });
    expect(place(26, 48)).toEqual({ x: 26, y: 48, hidden: "far" });
    // Under the rail's right edge: out to its right, 18 px. Under its middle: 32 px to its right. At the box's left
    // edge: 58 px, inside the cap. Each where the first rule put it.
    expect(place(40, 200)).toEqual({ x: 58, y: 200, hidden: null });
    expect(place(26, 200)).toEqual({ x: 58, y: 200, hidden: null });
    expect(place(0, 200)).toEqual({ x: 58, y: 200, hidden: null });
    for (const [x, y] of [[40, 200], [26, 200], [0, 200]] as const) expect(place(x, y)).toMatchObject(firstRule(x, y));
    // Under the foot of the cluster: just below it, 18 px. Deeper under it: 32 px. At its top edge: 52 px.
    expect(place(300, 40)).toEqual({ x: 300, y: 58, hidden: null });
    expect(place(300, 26)).toEqual({ x: 300, y: 58, hidden: null });
    expect(place(300, 6)).toEqual({ x: 300, y: 58, hidden: null });
    // Where the cluster meets the rail: the first rule went down out of the cluster, then right out of the rail, to the
    // corner clear of both (42 px). The nearest exit clear of both is the cluster's right end, 472 px off: hidden.
    expect(firstRule(40, 20)).toEqual({ x: 58, y: 58 });
    expect(place(40, 20)).toEqual({ x: 40, y: 20, hidden: "far" });
    // Under the cluster at the box's left edge there is no way down inside the box: the first rule carried the mark
    // along the band to its right end, 510 px off. Past the cap: at its point, hidden.
    expect(firstRule(2, 20)).toEqual({ x: 512, y: 20 });
    expect(place(2, 20)).toEqual({ x: 2, y: 20, hidden: "far" });
    // Just above the credit lines: up, 6 px. Clear of everything: where it is.
    expect(place(400, 596)).toEqual({ x: 400, y: 590, hidden: null });
    expect(place(400, 300)).toEqual({ x: 400, y: 300, hidden: null });
    // The phone's cap (a mark's width) would hide the marks under the middle of the rail and deep under the band.
    expect(placeMark({ x: 26, y: 200 }, { x: 26, y: 200 }, { clear, box, radius: 12, maxMove: MARK_MOVE_RADII * 12 }).hidden).toBe("far");
    // The same through the engine: a fine pointer's marks, the desktop rectangles, and no cap named.
    const container = { ownerDocument: fakeDocument, clientWidth: 837, clientHeight: 640 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    live.setKeepClear(clear);
    // Fake projection: x = (lon + 96.73) * 10,000, y = (43.55 - lat) * 10,000.
    const r = (id: string, x: number, y: number): StormPoint => ({ id, kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.55 - y / 10_000, lon: -96.73 + x / 10_000 });
    live.setStormDay({ day: "2025-07-09", reports: [r("a", 26, 48), r("b", 40, 200), r("c", 300, 40), r("d", 400, 300), r("e", 26, 260), r("f", 200, 26)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    expect(m("a").offset).toEqual([0, 0]);
    expect(m("a").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("a").element.style.visibility).toBe("hidden");
    expect(m("b").offset).toEqual([18, 0]);
    expect(m("c").offset).toEqual([0, 18]);
    expect(m("d").offset).toEqual([0, 0]);
    expect(m("e").offset).toEqual([32, 0]);
    expect(m("f").offset).toEqual([0, 32]);
    for (const id of ["b", "c", "d", "e", "f"]) expect(m(id).element.attrs.tabindex).toBeUndefined();
  });

  it("keeps a mark under the phone's stack at its point, hidden, and moves one under the Tools button at most 2R (MT5's check)", () => {
    // The phone in full screen, in the map element's pixels (390 x 844 at a coarse pointer): the Tools button, the credit
    // lines, and the chip, which is cover: marks are not moved round it.
    const tools = { left: 8, top: 600, right: 56, bottom: 648 };
    const credits = { left: 0, top: 654, right: 374, bottom: 690 };
    const chip = { left: 62, top: 550, right: 366, bottom: 648 };
    const box = { width: 374, height: 690 };
    const o = { clear: [tools, credits], cover: [chip], box, radius: 22, maxMove: MARK_MOVE_RADII * 22 };
    // Under the chip's foot, at its right: before, it was moved round the stack to the Tools button's column, 310 px
    // off (MT5's check, 390 x 844). Now it stays at its point, hidden behind the chip.
    expect(placeMark({ x: 350, y: 636 }, { x: 350, y: 636 }, o)).toEqual({ x: 350, y: 636, hidden: "covered" });
    expect(placeMark({ x: 100, y: 560 }, { x: 100, y: 560 }, o)).toEqual({ x: 100, y: 560, hidden: "covered" });
    // Under the Tools button near its top: up out of it, 34 px (at most 44), never right under the chip.
    expect(placeMark({ x: 32, y: 610 }, { x: 32, y: 610 }, o)).toEqual({ x: 32, y: 576, hidden: null });
    // At the Tools button's middle: 48 px up would be needed, so it stays at its point, hidden.
    expect(placeMark({ x: 32, y: 624 }, { x: 32, y: 624 }, o)).toEqual({ x: 32, y: 624, hidden: "far" });
    // Beside the stack, above the Tools button: where it is.
    expect(placeMark({ x: 30, y: 520 }, { x: 30, y: 520 }, o)).toEqual({ x: 30, y: 520, hidden: null });
    // A spread mark whose spot lies under the chip, though its point does not: out from under the chip's top edge, 34 px
    // from its spot, whole.
    expect(placeMark({ x: 60, y: 540 }, { x: 80, y: 560 }, o)).toEqual({ x: 80, y: 526, hidden: null });
    // Points just outside the chip (MT5's second check): a mark there is never shown part under it. 8, 2 or 20 px above
    // it: up to a radius and 2 px above its top (526); 4 px left of it, above the Tools button: 20 px left. Each whole,
    // and at most 44 px from its point.
    expect(placeMark({ x: 200, y: 542 }, { x: 200, y: 542 }, o)).toEqual({ x: 200, y: 526, hidden: null });
    expect(placeMark({ x: 200, y: 548 }, { x: 200, y: 548 }, o)).toEqual({ x: 200, y: 526, hidden: null });
    expect(placeMark({ x: 200, y: 530 }, { x: 200, y: 530 }, o)).toEqual({ x: 200, y: 526, hidden: null });
    expect(placeMark({ x: 58, y: 560 }, { x: 58, y: 560 }, o)).toEqual({ x: 38, y: 560, hidden: null });
    // 30 px above it, a mark's radius and more: where it is.
    expect(placeMark({ x: 200, y: 520 }, { x: 200, y: 520 }, o)).toEqual({ x: 200, y: 520, hidden: null });
    // In the 6 px gap between the Tools button and the chip: the nearest clear place is above the chip, 94 px up, so it
    // stays at its point, hidden.
    expect(placeMark({ x: 59, y: 620 }, { x: 59, y: 620 }, o)).toEqual({ x: 59, y: 620, hidden: "far" });
    // Under the credit lines within a radius of the box's edge, no exit lies inside the box: K11 left such a mark under
    // them, where no finger reaches it. With wholeOnly (the phone, a coarse pointer; P3) it is hidden at its point; with
    // a mouse above 600 px it stays as K11 had it.
    expect(placeMark({ x: 10, y: 670 }, { x: 10, y: 670 }, { ...o, wholeOnly: true })).toEqual({ x: 10, y: 670, hidden: "covered" });
    expect(placeMark({ x: 10, y: 670 }, { x: 10, y: 670 }, o)).toEqual({ x: 22, y: 668, hidden: null });
    expect(placeMark({ x: 370, y: 670 }, { x: 370, y: 670 }, { ...o, wholeOnly: true }).hidden).toBe("covered");
    // A mark moved clear of a control still shows with wholeOnly: just above the credit lines, 6 px up.
    expect(placeMark({ x: 200, y: 640 }, { x: 200, y: 640 }, { ...o, cover: [], wholeOnly: true })).toEqual({ x: 200, y: 630, hidden: null });
    // No mark that shows meets the chip: every point in a band round it is moved clear of it, or hidden.
    for (let x = 30; x <= 380; x += 4) {
      for (let y = 500; y <= 560; y += 2) {
        const q = placeMark({ x, y }, { x, y }, o);
        if (q.hidden) continue;
        const meets = q.x + 22 > chip.left && q.x - 22 < chip.right && q.y + 22 > chip.top && q.y - 22 < chip.bottom;
        expect(meets, `${x},${y} shows at ${q.x},${q.y}`).toBe(false);
        expect(Math.hypot(q.x - x, q.y - y)).toBeLessThanOrEqual(44);
      }
    }
    // Through the engine with a coarse pointer: offsets, the tab order, screen readers and drawing.
    const container = { ownerDocument: fakeDocument, clientWidth: 374, clientHeight: 690 } as unknown as HTMLElement;
    const { live, map } = make({ container, coarse: true });
    map.fire("load");
    map.zoomLevel = 12;
    live.setKeepClear([tools, credits], { cover: [chip], moveRadii: MARK_MOVE_RADII, wholeOnly: true });
    const r = (id: string, x: number, y: number): StormPoint => ({ id, kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.55 - y / 10_000, lon: -96.73 + x / 10_000 });
    live.setStormDay({ day: "2025-07-09", reports: [r("under-chip", 350, 636), r("tools-top", 32, 610), r("free", 200, 300), r("above-chip", 200, 542), r("edge", 10, 670)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    expect(m("under-chip").offset).toEqual([0, 0]);
    expect(m("under-chip").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(m("under-chip").element.style.visibility).toBe("hidden");
    expect(m("tools-top").offset).toEqual([0, -34]);
    expect(Math.hypot(...m("tools-top").offset)).toBeLessThanOrEqual(2 * 22);
    expect(m("tools-top").element.attrs.tabindex).toBeUndefined();
    expect(m("free").offset).toEqual([0, 0]);
    expect(m("free").element.style.visibility).toBeUndefined();
    // Under the credit lines at the box's edge: hidden at its point (wholeOnly).
    expect(m("edge").offset).toEqual([0, 0]);
    expect(m("edge").element.style.visibility).toBe("hidden");
    expect(m("edge").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    // 8 px above the chip: 16 px up, whole and in the tab order.
    expect(m("above-chip").offset).toEqual([0, -16]);
    expect(m("above-chip").element.attrs.tabindex).toBeUndefined();
    expect(m("above-chip").element.style.visibility).toBeUndefined();
    // No count bubble under the cover either: it is in the bubbles' filter with the controls.
    expect(map.layers.get(LIVE_IDS.bubbles).filter[1][1].coordinates).toHaveLength(3);
    // The chip closes: the mark under it shows again, 6 px up, clear of the credit lines; the one above it, at its point.
    live.setKeepClear([tools, credits], { moveRadii: MARK_MOVE_RADII });
    expect(m("above-chip").offset).toEqual([0, 0]);
    expect(m("under-chip").offset).toEqual([0, -6]);
    expect(m("under-chip").element.attrs.tabindex).toBeUndefined();
    expect(m("under-chip").element.style.visibility).toBe("");
    // A mark at the Tools button's middle would move 48 px: at its point, hidden.
    live.setStormDay({ day: "2025-07-09", reports: [r("tools-mid", 32, 624)], radarGeo: null });
    const mid = FakeMarker.all.find((x) => x.element.dataset.report === "tools-mid")!;
    expect(mid.offset).toEqual([0, 0]);
    expect(mid.element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    expect(mid.element.style.visibility).toBe("hidden");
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

  it("never bounces a report mark between a phone's touching controls, and hides one too far from clear (K11, MT5)", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 390, clientHeight: 495 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    live.setKeepClear([{ left: 8, top: 400, right: 56, bottom: 448 }, { left: 0, top: 454, right: 390, bottom: 495 }], { moveRadii: MARK_MOVE_RADII });
    // Fake projection: x = (lon + 96.73) * 10,000, y = (43.55 - lat) * 10,000: h1's point is at (40, 450), under both
    // padded rectangles; h2's at (40, 392), just above the Tools button.
    const r = (id: string, x: number, y: number): StormPoint => ({ id, kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.55 - y / 10_000, lon: -96.73 + x / 10_000 });
    live.setStormDay({ day: "2025-07-09", reports: [r("h1", 40, 450), r("h2", 40, 392)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    // Not coarse: a 12 px mark, padded by 14. Right of the Tools button is under the credit lines' padding, and above
    // the credit lines is under the Tools button's: the one clear way out is above the Tools button, at 386, 64 px up.
    // That is past a mark's width, so it stays at its point, hidden, rather than show over another place.
    expect(m("h1").offset).toEqual([0, 0]);
    expect(m("h1").element.attrs).toMatchObject({ tabindex: "-1", "aria-hidden": "true" });
    // Just above the Tools button: up 6 px, clear of both.
    expect(m("h2").offset).toEqual([0, -6]);
    expect(m("h2").element.attrs.tabindex).toBeUndefined();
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

  it("takes a finger's lasso as tapped corners only: a one-finger drag pans and draws nothing, double-tap zoom off (MT5)", async () => {
    const container = fakeContainer();
    const { live, map, events } = make({ coarse: true, container: container as unknown as HTMLElement });
    map.fire("load");
    live.setTool("lasso");
    await flush();
    // terra-draw loads (a pen may drag) but waits in its static mode.
    const td = FakeTerraDraw.last!;
    expect(td.modeName).toBe("static");
    expect(map.doubleClickZoom.enabled).toBe(false);
    expect(map.boxZoom.enabled).toBe(false);
    // A one-finger drag round some buildings: terra-draw never holds the map, so MapLibre pans it, and nothing is drawn.
    const adapter = td.options.adapter;
    gesture(container, map, "touch", loop([-96.72, 43.54]));
    expect(map.panned).toBe(11);
    expect(map.dragPan.enabled).toBe(true);
    expect(adapter.draggability).toEqual([]);
    expect(events).toEqual([]);
    expect(td.getSnapshot()).toEqual([]);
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

  describe("the lasso decides per gesture (MT5's check: a touchscreen laptop, a pen on a tablet)", () => {
    it("names the input a pointer type gets: a finger taps, a mouse or a pen drags", () => {
      expect(lassoGesture("touch")).toBe("taps");
      expect(lassoGesture("mouse")).toBe("drag-or-taps");
      expect(lassoGesture("pen")).toBe("drag-or-taps");
    });

    it("with a fine primary pointer: a finger's drag pans and draws nothing, its taps are corners; a mouse's drag draws", async () => {
      const container = fakeContainer();
      const { live, map, events } = make({ container: container as unknown as HTMLElement });
      map.fire("load");
      live.setTool("lasso");
      await flush();
      const td = FakeTerraDraw.last!;
      const adapter = td.options.adapter;
      expect(td.modeName).toBe("freehand");
      // The finger: terra-draw goes static as it touches, before its own listener sees the press, so the map pans.
      gesture(container, map, "touch", loop([-96.72, 43.54]));
      expect(td.modeName).toBe("static");
      expect(map.panned).toBe(11);
      expect(adapter.draggability).toEqual([]);
      expect(events).toEqual([]);
      // ... and double-tap zoom is off, so a double-tap closes the tapped corners and never zooms.
      expect(map.doubleClickZoom.enabled).toBe(false);
      const q: Position[] = [[-96.73, 43.55], [-96.72, 43.55], [-96.72, 43.56]];
      for (const at of q) {
        gesture(container, map, "touch", [at]);
        click(map, at);
      }
      expect(events).toEqual(q.map((at) => ({ type: "tap", at })));
      expect(map.panned).toBe(11);
      // The mouse: freehand again as it presses, so its drag holds the map still and draws a lasso, which replaces the
      // tapped corners.
      gesture(container, map, "mouse", loop([-96.71, 43.53]));
      expect(td.modeName).toBe("freehand");
      expect(map.panned).toBe(11);
      expect(adapter.draggability).toEqual([false, true]);
      expect(map.dragPan.enabled).toBe(true);
      expect(events.at(-1)).toMatchObject({ type: "drag" });
      const state = events.reduce(toolReducer, toolReducer(INITIAL_TOOL_STATE, { type: "choose", tool: "lasso" }));
      expect(state).toMatchObject({ tool: "lasso", done: true, problem: null });
      // Another tool: the presses no longer touch terra-draw's mode.
      live.setTool("measure-distance");
      await flush();
      expect(td.modeName).toBe("linestring");
      gesture(container, map, "touch", [[-96.73, 43.55]]);
      expect(td.modeName).toBe("linestring");
    });

    it("with a coarse primary pointer: a pen's drag still draws a freehand lasso", async () => {
      const container = fakeContainer();
      const { live, map, events } = make({ coarse: true, container: container as unknown as HTMLElement });
      map.fire("load");
      live.setTool("lasso");
      await flush();
      const td = FakeTerraDraw.last!;
      expect(td.modeName).toBe("static");
      gesture(container, map, "pen", loop([-96.71, 43.53]));
      expect(td.modeName).toBe("freehand");
      expect(map.panned).toBe(0);
      expect(events.at(-1)).toMatchObject({ type: "drag" });
      // The next finger is a finger again.
      gesture(container, map, "touch", loop([-96.72, 43.54]));
      expect(td.modeName).toBe("static");
      expect(map.panned).toBe(11);
      expect(map.doubleClickZoom.enabled).toBe(false);
    });

    it("tells the screen each lasso press's input (onLassoInput), so the hint can follow the pointer in use", async () => {
      const container = fakeContainer();
      const inputs: string[] = [];
      const { live, map } = make({ container: container as unknown as HTMLElement, onLassoInput: (i) => inputs.push(i) });
      map.fire("load");
      // Not while another tool is on.
      gesture(container, map, "touch", [[-96.73, 43.55]]);
      expect(inputs).toEqual([]);
      live.setTool("lasso");
      await flush();
      gesture(container, map, "touch", [[-96.73, 43.55]]);
      gesture(container, map, "mouse", [[-96.73, 43.55]]);
      gesture(container, map, "pen", [[-96.73, 43.55]]);
      expect(inputs).toEqual(["taps", "drag-or-taps", "drag-or-taps"]);
    });

    it("stops listening when the map is destroyed", () => {
      const container = fakeContainer();
      const { live } = make({ container: container as unknown as HTMLElement });
      expect(container.capture.pointerdown).toHaveLength(1);
      live.destroy();
      expect(container.capture.pointerdown).toHaveLength(0);
    });
  });

  it("follows a change of the primary pointer (setCoarse): bubble and mark size, a finger's reach, the lasso's start", async () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 800, clientHeight: 600 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    const radius = () => JSON.stringify(map.layers.get(LIVE_IDS.bubbles).paint["circle-radius"]);
    expect(radius()).toContain('["max",0,');
    // A dot 26 px away: out of a mouse's 22 px reach, inside a finger's 30.
    map.rendered = [{ id: 0, layer: { id: LIVE_IDS.dots }, properties: {}, geometry: { type: "Point", coordinates: [-96.731, 43.551] } }];
    const p0 = map.project([-96.731, 43.551]);
    expect(live.pickAt({ x: p0.x + 26, y: p0.y })).toBeNull();
    live.setTool("lasso");
    await flush();
    const td = FakeTerraDraw.last!;
    expect(td.modeName).toBe("freehand");
    live.setCoarse(true);
    expect(radius()).toContain('["max",22,');
    expect(JSON.stringify(map.layers.get(LIVE_IDS.bubbleShadow).paint["circle-radius"])).toContain('["max",22,');
    expect(live.pickAt({ x: p0.x + 26, y: p0.y })).toMatchObject({ kind: "building", id: 0 });
    expect(td.modeName).toBe("static");
    expect(map.doubleClickZoom.enabled).toBe(false);
    // Marks follow too: two marks 30 px apart overlap a coarse mark's 44 px, so they fan out.
    const r = (id: string, x: number): StormPoint => ({ id, kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.52, lon: -96.73 + x / 10_000 });
    live.setStormDay({ day: "2025-07-09", reports: [r("a", 300), r("b", 330)], radarGeo: null });
    const m = (id: string) => FakeMarker.all.find((x) => x.element.dataset.report === id)!;
    expect(m("a").offset).toEqual([-9, 0]);
    live.setCoarse(false);
    expect(m("a").offset).toEqual([0, 0]);
    expect(radius()).toContain('["max",0,');
    expect(td.modeName).toBe("freehand");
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

// Job pins by pipeline step and storm opportunity leads (Carson, 2026-11-29, decision register part G).
describe("job pins and storm opportunity leads (part G)", () => {
  const pin = (id: string, lon: number, lat: number, x: Partial<JobPinOnMap> = {}): JobPinOnMap => ({ id, at: [lon, lat], step: "quote", digits: id.slice(2), label: `${id}, Quote, 1 Synthetic St. Open its card`, approximate: false, ...x });
  const pinMark = (id: string) => FakeMarker.all.find((m) => m.element.dataset.pin === id)!;

  it("draws each pin as a button with its step's pinned badge and its P-number digits, and opens it on a press", () => {
    const pressed: string[] = [];
    const { live, map } = make({ onPin: (id) => pressed.push(id) });
    map.fire("load");
    live.setPins([pin("P-9001", -96.72, 43.54), pin("P-9002", -96.71, 43.53, { step: "lost-dead", approximate: true, selected: true }), pin("P-9003", -96.7, 43.52, { step: null })]);
    const a = pinMark("P-9001");
    expect(a.added).toBe(true);
    expect(a.element.tagName).toBe("BUTTON");
    expect(a.element.className).toBe("rt-jpin sv-f");
    expect((a.element as unknown as { innerHTML: string }).innerHTML).toBe('<svg aria-hidden="true" focusable="false"><use href="#rts-quote"></use></svg><i>9001</i>');
    expect(a.element.attrs["aria-label"]).toBe("P-9001, Quote, 1 Synthetic St. Open its card");
    expect(a.element.dataset.step).toBe("quote");
    expect(pinMark("P-9002").element.className).toBe("rt-jpin sv-f is-approx is-sel");
    expect((pinMark("P-9003").element as unknown as { innerHTML: string }).innerHTML).toContain("#rts-none");
    pinMark("P-9002").element.click();
    expect(pressed).toEqual(["P-9002"]);
    // While a drawing tool is on, a tap on a pin goes through to the map (a corner), never to the pin.
    expect(a.element.style.pointerEvents).toBe("");
    live.setTool("measure-area");
    expect(a.element.style.pointerEvents).toBe("none");
    live.setTool("select");
    expect(a.element.style.pointerEvents).toBe("");
    // The pins stand on index buildings: the buildings' credit line shows while they do.
    live.setLayers({ dots: false });
    expect(attribution(map).options.customAttribution).toContain("USA Structures");
    // "My properties" off: the pins come off the map; on, back.
    live.setLayers({ pins: false });
    expect(a.added).toBe(false);
    expect(attribution(map).options.customAttribution).not.toContain("USA Structures");
    live.setLayers({ pins: true });
    expect(a.added).toBe(true);
    live.setPins(null);
    expect(FakeMarker.all.filter((m) => m.element.dataset.pin && m.added)).toEqual([]);
  });

  it("lays pins out with the report marks: spread apart where they meet, kept clear of the controls (K11: pins are marks)", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 800, clientHeight: 600 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    live.setStormDay({ day: "2025-07-09", reports: [{ id: "h1", kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.52, lon: -96.7 }], radarGeo: null });
    live.setPins([pin("P-9001", -96.7, 43.52), pin("P-9002", -96.68, 43.549)]);
    live.setKeepClear([{ left: 0, top: 0, right: 800, bottom: 40 }]);
    const h1 = FakeMarker.all.find((m) => m.element.dataset.report === "h1")!;
    // The hail mark and the pin on one point: fanned out left and right, by the larger radius (the pin's 19 px).
    expect(h1.offset).toEqual([21, 0]);
    expect(pinMark("P-9001").offset).toEqual([-21, 0]);
    // A pin under the cluster's band moves just below it: its own radius and 2 px from the band's edge.
    expect(pinMark("P-9002").offset).toEqual([0, 51]);
  });

  it("draws the storm opportunity leads: blue bubbles to z13, dots to z15, the badge from z16, never under the controls", () => {
    const { live, map } = make();
    map.fire("load");
    for (const id of [LIVE_IDS.oppBubbles, LIVE_IDS.oppCounts, LIVE_IDS.oppDots, LIVE_IDS.oppBadges]) expect(map.visible(id), id).toBe(false);
    expect(map.layers.get(LIVE_IDS.oppBubbles)).toMatchObject({ maxzoom: 14, paint: { "circle-color": "#2E6BFF" } });
    // Below z16 a ring dot with a white middle (UX review 1): never a filled blue dot like an Interested door.
    expect(map.layers.get(LIVE_IDS.oppDots)).toMatchObject({ maxzoom: 16, paint: { "circle-color": "#FFFFFF", "circle-stroke-color": "#2E6BFF", "circle-stroke-width": 2.5 } });
    // No 2D canvas here: the badge layer falls back to a blue circle.
    expect(map.layers.get(LIVE_IDS.oppBadges)).toMatchObject({ minzoom: 16, type: "circle" });
    expect(map.sources.get(LIVE_IDS.opp)).toMatchObject({ cluster: true, clusterMaxZoom: 13 });
    const fc = opportunityFeatures([{ building: 1, at: [-96.731, 43.551], day: "2025-07-09" }]);
    live.setStormDay({ day: "2025-07-09", reports: [{ id: "h1", kind: "hail", time: "2025-07-10T05:44:00Z", magnitude: 1, lat: 43.551, lon: -96.73 }], radarGeo: null });
    live.setOpportunities(fc);
    expect(map.sources.get(LIVE_IDS.opp).data).toBe(fc);
    for (const id of [LIVE_IDS.oppBubbles, LIVE_IDS.oppCounts, LIVE_IDS.oppDots, LIVE_IDS.oppBadges]) expect(map.visible(id), id).toBe(true);
    // Under the controls laid over the map: left out at every zoom (K11), each layer keeping its own filter.
    live.setKeepClear([{ left: 0, top: 0, right: 100, bottom: 40 }]);
    expect(map.layers.get(LIVE_IDS.oppDots).filter[0]).toBe("all");
    expect(map.layers.get(LIVE_IDS.oppDots).filter[1]).toEqual(["!", ["has", "point_count"]]);
    expect(map.layers.get(LIVE_IDS.oppBubbles).filter[1]).toEqual(["has", "point_count"]);
    live.setKeepClear([]);
    expect(map.layers.get(LIVE_IDS.oppDots).filter).toEqual(["!", ["has", "point_count"]]);
    // A tap on one picks its building; the layer off, it is no longer drawn or picked.
    map.rendered = [{ id: 1, layer: { id: LIVE_IDS.oppDots }, properties: { b: 1 }, geometry: { type: "Point", coordinates: [-96.731, 43.551] } }];
    const p = map.project([-96.731, 43.551]);
    expect(live.pickAt({ x: p.x + 2, y: p.y })).toEqual({ kind: "building", id: 1, at: [-96.731, 43.551] });
    live.setLayers({ opportunities: false });
    expect(map.visible(LIVE_IDS.oppDots)).toBe(false);
    expect(live.pickAt({ x: p.x + 2, y: p.y })).toBeNull();
    live.setLayers({ opportunities: true });
    live.setOpportunities(null);
    expect(map.visible(LIVE_IDS.oppDots)).toBe(false);
  });

  // Code review 17: the old test only checked the two null cases, so the drawing code never ran in a test.
  it("draws the opportunity badge, the pinned binoculars in #2E6BFF with its S on a blue disc, where a 2D canvas is at hand", () => {
    expect(opportunityBadge(undefined)).toBeNull();
    expect(opportunityBadge(fakeDocument as unknown as Document)).toBeNull();
    const calls: Array<[string, unknown[]]> = [];
    const styles: Array<[string, unknown]> = [];
    const g: any = new Proxy(
      {},
      {
        get(t: any, k: string) {
          if (k === "getImageData") return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
          if (k in t) return t[k];
          return (...a: unknown[]) => calls.push([k, a]);
        },
        set(t: any, k: string, v: unknown) {
          t[k] = v;
          styles.push([k, v]);
          calls.push(["set:" + k, [v]]);
          return true;
        },
      },
    );
    const canvas: any = { width: 0, height: 0, getContext: (kind: string) => (kind === "2d" ? g : null) };
    const img = opportunityBadge({ createElement: () => canvas } as unknown as Document)!;
    expect(img).toMatchObject({ width: 52, height: 52 });
    expect(img.data).toHaveLength(52 * 52 * 4);
    const fills = styles.filter(([k]) => k === "fillStyle").map(([, v]) => v);
    // The badge's blue square, then (after the white binoculars, stroked) the blue S disc and its white letter.
    expect(fills).toEqual(["#2E6BFF", "#2E6BFF", "#FFFFFF"]);
    const text = calls.find(([k]) => k === "fillText")!;
    expect(text[1][0]).toBe("S");
    const i = calls.findIndex(([k]) => k === "fillText");
    // The letter is drawn white, on the blue disc.
    expect(calls.slice(0, i).reverse().find(([k]) => k === "set:fillStyle")![1][0]).toBe("#FFFFFF");
    expect(calls.filter(([k]) => k === "stroke").length).toBeGreaterThanOrEqual(3);
  });

  // Code review 3: the bubbles were drawn 14 px right and 14 px up of their point, past the 26 px pad of the keep-clear
  // filter, so a bubble could reach 10.5 px under the rail on a touch screen.
  it("never draws an opportunity mark further from its point than the keep-clear pad reaches, on either pointer", () => {
    for (const coarse of [false, true]) {
      const { live, map } = make();
      map.fire("load");
      live.setCoarse?.(coarse);
      for (const id of [LIVE_IDS.oppBubbles, LIVE_IDS.oppCounts]) {
        expect(map.layers.get(id).paint?.["circle-translate"], id).toBeUndefined();
        expect(map.layers.get(id).paint?.["text-translate"], id).toBeUndefined();
      }
      live.setOpportunities(opportunityFeatures([{ building: 1, at: [-96.731, 43.551], day: "2025-07-09" }]));
      live.setKeepClear([{ left: 100, top: 100, right: 200, bottom: 140 }]);
      const f = map.layers.get(LIVE_IDS.oppBubbles).filter;
      expect(f[0]).toBe("all");
      const ring = f[2][1][1].coordinates[0][0] as Position[];
      const xs = ring.map((q) => map.project(q).x), ys = ring.map((q) => map.project(q).y);
      const pad = Math.min(100 - Math.min(...xs), Math.max(...xs) - 200, 100 - Math.min(...ys), Math.max(...ys) - 140);
      expect(pad).toBeGreaterThanOrEqual(oppReachPx(coarse) - 1e-6);
    }
  });

  // UX review 6: each gray building bubble got a blue bubble on its upper right, two numbers per place.
  it("lets the gray building count bubbles step aside while storm opportunity leads show, keeping the dots", () => {
    const { live, map } = make();
    map.fire("load");
    expect(map.visible(LIVE_IDS.bubbles)).toBe(true);
    live.setOpportunities(opportunityFeatures([{ building: 1, at: [-96.731, 43.551], day: "2025-07-09" }]));
    for (const id of [LIVE_IDS.bubbleShadow, LIVE_IDS.bubbles, LIVE_IDS.counts]) expect(map.visible(id), id).toBe(false);
    expect(map.visible(LIVE_IDS.dots)).toBe(true);
    expect(map.visible(LIVE_IDS.oppBubbles)).toBe(true);
    live.setLayers({ opportunities: false });
    expect(map.visible(LIVE_IDS.bubbles)).toBe(true);
    live.setLayers({ opportunities: true });
    live.setOpportunities(null);
    expect(map.visible(LIVE_IDS.bubbles)).toBe(true);
  });

  it("fits the map to bounds, padded, never past z16 (a group's or a day's opportunity leads)", () => {
    const { live, map } = make();
    map.fire("load");
    live.fitTo([-96.8, 43.5, -96.7, 43.6], { padding: { top: 10, right: 20, bottom: 30, left: 60 } });
    expect(map.fitted).toEqual([[[[-96.8, 43.5], [-96.7, 43.6]], { padding: { top: 10, right: 20, bottom: 30, left: 60 }, maxZoom: 16, duration: 300 }]]);
    live.fitTo([1, 1, 0, 0]);
    expect(map.fitted).toHaveLength(1);
  });

  // UX review 12: the building "Show on the map" opened looked like every other badge round it.
  it("rings the open building's opportunity badge", () => {
    const { live, map } = make();
    map.fire("load");
    live.setOpportunities(opportunityFeatures([{ building: 7, at: [-96.731, 43.551], day: "2025-07-09" }]));
    expect(map.visible(LIVE_IDS.oppSel)).toBe(true);
    live.setOpen(7);
    expect(map.layers.get(LIVE_IDS.oppSel).filter).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], 7]]);
    live.setOpen(null);
    expect(map.layers.get(LIVE_IDS.oppSel).filter).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], -1]]);
  });

  // Adversarial check L4 (2026-11-29): the ring was outside the keep-clear filter, so it could be drawn under the rail.
  it("keeps the open building's ring clear of the controls, as the badge it rings", () => {
    const { live, map } = make();
    map.fire("load");
    live.setOpportunities(opportunityFeatures([{ building: 7, at: [-96.731, 43.551], day: "2025-07-09" }]));
    live.setKeepClear([{ left: 100, top: 100, right: 200, bottom: 140 }]);
    live.setOpen(7);
    const ring = map.layers.get(LIVE_IDS.oppSel).filter;
    const badges = map.layers.get(LIVE_IDS.oppBadges).filter;
    expect(ring[0]).toBe("all");
    expect(ring[1]).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], 7]]);
    // The same keep-clear part as the badges'.
    expect(ring[2]).toEqual(badges[2]);
    live.setOpen(null);
    expect(map.layers.get(LIVE_IDS.oppSel).filter[1]).toEqual(["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], -1]]);
    expect(map.layers.get(LIVE_IDS.oppSel).filter[2]).toEqual(badges[2]);
  });

  // Code review 8, UX review 4: every change of the selection rebuilt every pin button, so the pressed one left the
  // page and focus fell to the body; Enter and Space reached the map's own keys.
  it("keeps each pin's button while only its selection or name changes, and keeps Enter and Space for the pin", () => {
    const { live, map } = make();
    map.fire("load");
    live.setPins([pin("P-9001", -96.72, 43.54, { title: "P-9001 · Quote" }), pin("P-9002", -96.71, 43.53)]);
    const el = pinMark("P-9001").element;
    expect(el.attrs.title).toBe("P-9001 · Quote");
    live.setPins([pin("P-9001", -96.72, 43.54, { selected: true, label: "P-9001, Quote, 1 Synthetic St. Card open" }), pin("P-9002", -96.71, 43.53)]);
    expect(pinMark("P-9001").element).toBe(el);
    expect(el.className).toBe("rt-jpin sv-f is-sel");
    expect(el.attrs["aria-label"]).toBe("P-9001, Quote, 1 Synthetic St. Card open");
    // MapLibre's own classes on the marker element stay (its absolute position): only is-sel is toggled.
    el.classList.add("maplibregl-marker");
    live.setPins([pin("P-9001", -96.72, 43.54, { title: "P-9001 · Quote" }), pin("P-9002", -96.71, 43.53)]);
    expect(el.className).toBe("rt-jpin sv-f maplibregl-marker");
    // A moved step or point builds the buttons again.
    live.setPins([pin("P-9001", -96.72, 43.54, { step: "install" }), pin("P-9002", -96.71, 43.53)]);
    expect(FakeMarker.all.filter((m) => m.element.dataset.pin === "P-9001" && m.added)).toHaveLength(1);
    const now = FakeMarker.all.filter((m) => m.element.dataset.pin === "P-9001" && m.added)[0]!.element;
    expect(now.dataset.step).toBe("install");
    let stopped = 0;
    for (const key of ["Enter", " ", "ArrowLeft"]) for (const fn of now.listeners.keydown ?? []) fn({ key, stopPropagation: () => stopped++ });
    expect(stopped).toBe(2);
  });

  it("tags an approximate pin with ≈ beside its digits (shape, not only colour)", () => {
    const { live, map } = make();
    map.fire("load");
    live.setPins([pin("P-9001", -96.72, 43.54, { approximate: true })]);
    expect((pinMark("P-9001").element as unknown as { innerHTML: string }).innerHTML).toBe('<svg aria-hidden="true" focusable="false"><use href="#rts-quote"></use></svg><i>9001</i><b aria-hidden="true">≈</b>');
  });

  // UX review 7: pins whose middles were a circle apart but whose boxes met ran their digits together ("1021031").
  it("spreads two pins whose boxes meet, even when their middles are further apart than two radii", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 800, clientHeight: 600 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.fire("load");
    // 30 px across and 25 px down: 39 px apart (more than 2 × 19), but the boxes (40 × 42) overlap.
    live.setPins([pin("P-9001", -96.73 + 0.03, 43.55 - 0.03), pin("P-9002", -96.73 + 0.033, 43.55 - 0.0325)]);
    const a = pinMark("P-9001").offset, b = pinMark("P-9002").offset;
    const pa = map.project([-96.7, 43.52]), pb = map.project([-96.697, 43.5175]);
    const dx = Math.abs(pa.x + a[0] - (pb.x + b[0])), dy = Math.abs(pa.y + a[1] - (pb.y + b[1]));
    expect(dx >= 2 * PIN_HALF(false).w || dy >= 2 * PIN_HALF(false).h).toBe(true);
  });

  // Code review 13, UX review 7: "1038" ran into the "459" bubble: no count bubble is drawn under a pin.
  it("leaves the count bubbles out under each shown pin, padded past its box", () => {
    const container = { ownerDocument: fakeDocument, clientWidth: 800, clientHeight: 600 } as unknown as HTMLElement;
    const { live, map } = make({ container });
    map.zoomLevel = 12;
    map.fire("load");
    expect(map.layers.get(LIVE_IDS.bubbles).filter).toBeUndefined();
    live.setPins([pin("P-9001", -96.7, 43.52)]);
    map.fire("moveend");
    const f = map.layers.get(LIVE_IDS.bubbles).filter;
    expect(f[0]).toBe("!");
    const ring = f[1][1].coordinates[0][0] as Position[];
    const p = map.project([-96.7, 43.52]);
    const xs = ring.map((q) => map.project(q).x), ys = ring.map((q) => map.project(q).y);
    expect(Math.min(...xs)).toBeCloseTo(p.x - PIN_HALF(false).w - PIN_BUBBLE_PAD_PX, 6);
    expect(Math.max(...ys)).toBeCloseTo(p.y + PIN_HALF(false).h + PIN_BUBBLE_PAD_PX, 6);
    expect(map.layers.get(LIVE_IDS.counts).filter).toEqual(f);
    live.setLayers({ pins: false });
    map.fire("moveend");
    expect(map.layers.get(LIVE_IDS.bubbles).filter).toBeNull();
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
