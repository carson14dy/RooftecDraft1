/**
 * The live map engine (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.2 option 5, §11.5, §8.1; mount
 * design §1, §4, §5, §8 and §9). Framework-free: the static draft's Maps board and the AWS app's Maps screen both
 * drive one MapLibre map through it, with the same look and words.
 *
 * The caller controls loading. MapLibre is passed in (`maplibre`), and terra-draw is passed in or imported on the
 * first drawing tool. The engine never calls setWorkerUrl (the caller decides where the worker comes from) and never
 * calls setStyle: the style is an input, so this module holds no live map address and the draft bundle never gets one.
 *
 * What it owns:
 * - the map: no keyboard handler (the map box is the one focus stop), no rotation or pitch, the canvas out of the tab
 *   order and hidden from screen readers;
 * - the credit lines, in an attribution control that is always visible (never compact) and holds no MapLibre link,
 *   each source's line shown only while that source is on the map, and a neutral "Full credits" link (§8.1);
 * - the pinned look (mount design §4): the building index as gray count bubbles to z13 and gray dots with a white edge
 *   from z14, with the street style's flat footprints under them from z17; the picked building ringed in ink, the open
 *   one in blue; the radar bands in slate with the outer edge dashed; outside radar coverage and outside the stored
 *   storm area hatched; storm reports as the pinned round marks (DOM buttons); the heatmap; the side lengths;
 * - the drawing tools through terra-draw, mapped to Rooftec's tool reducer events (app/map/tools.ts), following the
 *   terra-draw spike of 2026-11-28 on MapLibre 6.16.0; the lasso takes a drag (terra-draw's freehand mode) or tapped
 *   corners (drawn by the engine itself, since freehand mode takes drags only), as its hint says (T17);
 * - failure: a 15 s load timer, a WebGL error, a source that fails before load and a lost WebGL context all call
 *   onFail. Sprite, glyph and image errors never take the map down, as in MapView.tsx.
 */

import { attributionHtml, type CreditSource } from "./credits";
import { EDGE_LENGTH_SOURCE_ID, edgeLengthLayer } from "./geolibre/edge-lengths";
import { clusterCirclePaint, heatmapPaint } from "./geolibre/paint";
import { simplify, type Position } from "./geometry";
import { buildingFeatures, buildingsInBox, countInBox, type BuildingPoints } from "./pack";
import { reportAria, reportLetter, stormDayOf, reportInstant, windMarked, storedAreaMask, viewLeavesStoredArea, type RadarBands, type StormPoint } from "./storm-day";
import { drawingFeatures, LASSO_TOLERANCE_M, TOOL_SHAPE, type Tool, type ToolEvent } from "./tools";
import { bandEntryZoom, bandOf, ZOOM_LIMITS, type Band } from "./zoom-bands";

// ---- Inputs and outputs -------------------------------------------------------------------------------------------

/** The parts of the maplibre-gl module the engine uses. A namespace with a `default` export is read too. */
export interface MapLibreModule {
  Map: new (options: Record<string, unknown>) => any;
  AttributionControl: new (options: { compact?: boolean; customAttribution?: string | string[] }) => any;
  Marker: new (options: { element: HTMLElement; anchor?: string }) => any;
}

/** terra-draw and its MapLibre adapter (terra-draw 1.40.0, terra-draw-maplibre-gl-adapter 1.5.0). */
export interface TerraDrawModules {
  core: {
    TerraDraw: new (options: any) => any;
    TerraDrawLineStringMode: new (options?: any) => any;
    TerraDrawPolygonMode: new (options?: any) => any;
    TerraDrawFreehandMode: new (options?: any) => any;
    TerraDrawPointMode: new (options?: any) => any;
    /** Undo while drawing only. The session level is not used: it would keep every finished shape for the map's life. */
    TerraDrawModeUndoRedo: new (options?: any) => any;
  };
  adapter: { TerraDrawMapLibreGLAdapter: new (options: any) => any };
}

export type Box = { west: number; south: number; east: number; north: number };
type BoxInput = Box | readonly [number, number, number, number];

/** A credit line for the attribution control: plain HTML always shows; with a source, only while that source shows. */
export type AttributionLine = string | { source: CreditSource; html: string };

export type LiveMapFailure = "device" | "style" | "timeout" | "context";

export interface LiveMapView {
  center: Position;
  zoom: number;
  band: Band;
  /** The building points inside the view; 0 while the dots are off (as the pinned status line counts them). */
  pointsInView: number;
  bounds: Box;
  /** True while part of the view lies outside the stored storm area (§5.3); false with no stored area given. */
  outsideStoredArea: boolean;
}

export type PickHit =
  | { kind: "building"; id: number; at: Position }
  | { kind: "cluster"; at: Position; count: number; clusterId: number | null };

export interface LiveMapTap {
  at: Position;
  px: { x: number; y: number };
  band: Band;
  /** The nearest building dot or bubble within a finger's width, or null. */
  hit: PickHit | null;
}

export interface LayerSwitches {
  /** "Building dots": the index bubbles and dots (and their rings). */
  dots: boolean;
  /** "Canvass status colors": on the live map every real building is one gray either way, so nothing changes. */
  colour: boolean;
  /** "Storm reports": the report marks, with a storm day on the map. */
  reports: boolean;
  /** "Radar estimates": the three bands and the no-coverage hatch, with a storm day on the map. */
  radar: boolean;
  /** "Storm outlook" (O17), off by default; it needs no storm day (setOutlook). */
  outlook: boolean;
  /** "Weather service warnings" (O16), off by default. */
  warnings: boolean;
  /** The door-knock heatmap (O19), off by default. */
  heatmap: boolean;
}

export interface StormDayOnMap {
  /** The storm day (YYYY-MM-DD), for the report marks' words; each report's own storm day where absent. */
  day?: string;
  /** The report points to draw: storm-day.ts reportsShown() decides which. */
  reports: readonly StormPoint[];
  /** The radar estimate binned by radarBandCells(), or null when none is stored for the day. */
  radarGeo: RadarBands | null;
}

export interface GeoJsonCollection {
  type: "FeatureCollection";
  features: readonly unknown[];
}

export interface LiveMapOptions {
  maplibre: MapLibreModule | { default: MapLibreModule };
  /** terra-draw and its adapter, or a function that loads them; by default they are imported on the first drawing tool. */
  terraDraw?: TerraDrawModules | (() => Promise<TerraDrawModules>);
  container: HTMLElement;
  /** The style to draw: the pack style in the draft, withAerial(rooftecStreetStyle()) on AWS. Never changed later. */
  style: object;
  /** The style's aerial photo layer, hidden until setAerial(true) (B1: the map starts on Street every time). */
  aerialLayerId?: string;
  /** The box the data covers: the start view when `home` is not given. */
  bounds?: BoxInput;
  /** The camera stays inside this box. */
  maxBounds?: BoxInput;
  minZoom?: number;
  maxZoom?: number;
  /** The start view and the view home() returns to. */
  home?: { center: Position; zoom: number };
  /** The building points (pack.ts decodeBuildings), or null for none. */
  index: BuildingPoints | null;
  /** The stored storm area (§5.3): its edge and the hatch outside it show with a storm day; null for none. */
  storedArea: BoxInput | null;
  attribution: { lines: readonly AttributionLine[]; creditsHref: string };
  /** A coarse pointer: 44 px bubbles and a 30 px finger (T7), against 22 px. */
  coarse?: boolean;
  /** Font stacks the style serves glyphs for. */
  fonts?: { regular: string[]; bold: string[] };
  /** The load timer, 15 s unless given. */
  loadTimeoutMs?: number;
  onReady?: () => void;
  onFail?: (reason: LiveMapFailure, detail?: string) => void;
  /** After load and after every move ends. */
  onView?: (view: LiveMapView) => void;
  /** A tap on the map while Select is the tool. */
  onTap?: (tap: LiveMapTap) => void;
  /** A storm report mark was pressed. */
  onReport?: (id: string, element: HTMLElement) => void;
  /** The position mark was pressed. */
  onMe?: (element: HTMLElement) => void;
  /**
   * The drawing, as Rooftec's tool reducer events: feed each one to toolReducer(). Some are sent from inside terra-draw's
   * own events, so a screen that answers one by calling clearDrawing, setTool or drawCancel does so after it (in its
   * next render or a microtask), never inside onDraw.
   */
  onDraw?: (event: ToolEvent) => void;
  /** While a line or shape is being drawn: every position so far, the pointer's included (for a running reading). */
  onDrawLive?: (positions: Position[], tool: Tool) => void;
  /** terra-draw could not be loaded or started: the drawing tools cannot work, the map still does. */
  onDrawFail?: (error: unknown) => void;
  /** Some tiles failed after the map loaded (T13's tile note). */
  onTileTrouble?: () => void;
}

export interface LiveMap {
  zoom(): number;
  zoomIn(): void;
  zoomOut(): void;
  /** Eases to a band's entry zoom (12, 14 or 17), round `around` or the current centre. */
  easeToBand(band: Band, around?: Position): void;
  easeTo(center: Position, zoom?: number): void;
  home(): void;
  /** Pans by pixels (the T7 keys pan 15% of the box). */
  panBy(dx: number, dy: number): void;
  setAerial(on: boolean): void;
  setLayers(patch: Partial<LayerSwitches>): void;
  /** The storm day's reports and radar estimate (a reports day and its radar), or null to take the day off. */
  setStormDay(day: StormDayOnMap | null): void;
  /**
   * The storm outlook's areas (storm-day.ts outlookFeatures()), or null. A forecast is its own class (R2) and its own
   * Layers row (O17), so it shows with no storm day and stays when the day is taken off.
   */
  setOutlook(collection: GeoJsonCollection | null): void;
  setWarnings(collection: GeoJsonCollection | null): void;
  setHeatmap(collection: GeoJsonCollection | null): void;
  /** Switches the drawing tool (Select is terra-draw's static mode). A half-drawn or finished shape is dropped. */
  setTool(tool: Tool): void;
  /** "Undo corner", Backspace: removes the last corner, through terra-draw while drawing. Sends `undo` through onDraw. */
  drawUndo(): void;
  /** "Finish", Enter: finishes the line or shape. Sends `finish` through onDraw. */
  drawFinish(): void;
  /** "Cancel", Esc: drops the shape; with none, sends `escape` so the reducer goes back to Select. */
  drawCancel(): void;
  /** Clears what was drawn, after the screen has used it (the reducer's `consumed`). */
  clearDrawing(): void;
  /** The side-length labels (rail.ts sideLengths), or null to clear them. */
  setSideLengths(collection: GeoJsonCollection | null): void;
  /** The keyboard-picked building, ringed in ink (K10). */
  setCurrent(id: number | null): void;
  /** The open building, ringed in blue (K10). */
  setOpen(id: number | null): void;
  /** The nearest building dot or bubble within a finger's width of a point in the map box. */
  pickAt(px: { x: number; y: number }, radius?: number): PickHit | null;
  /** The building points in view, north to south then west to east (T7); none while the dots are off. */
  pointsInView(): number[];
  /** Shows the viewer's position mark (O11), or removes it. The position is kept in the mark only. */
  showMe(at: Position | null): void;
  project(at: Position): { x: number; y: number } | null;
  unproject(px: { x: number; y: number }): Position | null;
  resize(): void;
  destroy(): void;
  /** The MapLibre map, for what the engine does not cover. */
  map(): any;
}

// ---- The pinned look ----------------------------------------------------------------------------------------------

export const LOOK = {
  ink: "#0F1B2A",
  white: "#FFFFFF",
  blue: "#2E6BFF",
  /** Maps.css .is-nocol .kit-dot: the one gray of a building with no door result. */
  dot: "#7C8794",
  /** .kit-bub.is-idx: the index bubble. */
  bubbleFill: "rgba(246,247,249,0.94)",
  bubbleEdge: "#5C6673",
  /** The hail bands: slate rgba(71,85,105) at .10, .20 and .36, the outer edge dashed #475569. */
  slate: "rgb(71,85,105)",
  slateEdge: "#475569",
  bandOpacity: [0.1, 0.2, 0.36] as const,
  warning: "#B45309",
} as const;

export const LIVE_IDS = {
  index: "rt-index",
  bubbles: "rt-index-bubbles",
  counts: "rt-index-counts",
  dots: "rt-index-dots",
  curHalo: "rt-cur-halo",
  cur: "rt-cur",
  openHalo: "rt-open-halo",
  open: "rt-open",
  radar: "rt-radar",
  radarBands: ["rt-radar-0", "rt-radar-1", "rt-radar-2"] as const,
  radarEdge: "rt-radar-edge",
  radarEdgeLine: "rt-radar-edge-line",
  noCoverage: "rt-nocov",
  noCoverageFill: "rt-nocov-fill",
  stored: "rt-stored",
  storedOutside: "rt-stored-outside",
  storedEdge: "rt-stored-edge",
  outlook: "rt-outlook",
  outlookFill: "rt-outlook-fill",
  outlookLine: "rt-outlook-line",
  outlookLabel: "rt-outlook-label",
  warnings: "rt-warnings",
  warningsFill: "rt-warnings-fill",
  warningsLine: "rt-warnings-line",
  heat: "rt-heat",
  heatLayer: "rt-heat-layer",
  hatch: "rt-hatch",
  lasso: "rt-lasso",
  lassoFill: "rt-lasso-fill",
  lassoLine: "rt-lasso-line",
  lassoCorners: "rt-lasso-corners",
} as const;

/**
 * terra-draw's closing distance in pixels (its pointerDistance, 40 by default), passed to its line and polygon modes
 * so the engine's own checks use the same distance: a click this close to the first or last corner closes the shape.
 */
export const CLOSE_PX = 40;
/** A double-click's second click comes within this many milliseconds of the first. */
export const STRAY_MS = 600;
/**
 * A freehand "drag" that never leaves this many pixels from where it began is a tap's jitter (terra-draw starts a
 * freehand drag after 1 px; its own drawing slop is 8 px): the map's click event takes it as a tap.
 */
export const TAP_SLOP_PX = 8;

/** Rooftec's tools as terra-draw modes (the spike's mapping): Select is "static"; never the marker mode. */
export const TERRA_DRAW_MODE: Record<Tool, string> = {
  select: "static",
  "measure-distance": "linestring",
  "measure-area": "polygon",
  lasso: "freehand",
  territory: "polygon",
  pin: "point",
};

/**
 * The hatch for outside radar coverage and outside the stored storm area: slate diagonal lines on clear, made in
 * code (no image file), for map.addImage.
 */
export function hatchPattern(size = 8): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x + y) % size >= 2) continue;
      const i = (y * size + x) * 4;
      data[i] = 0x47;
      data[i + 1] = 0x55;
      data[i + 2] = 0x69;
      data[i + 3] = 150;
    }
  }
  return { width: size, height: size, data };
}

/** The pinned bubble size (KIT:MAP size(n) = round(26 + 5·log10 n) px across), as a circle radius. */
function bubbleRadius(coarse: boolean): unknown[] {
  const across = ["round", ["+", 26, ["*", 5, ["log10", ["max", 1, ["coalesce", ["get", "point_count"], 1]]]]]];
  return ["max", coarse ? 22 : 0, ["/", across, 2]];
}

/** The dot radius by zoom, plus an offset for the rings around it. */
function dotRadius(offset = 0): unknown[] {
  return ["interpolate", ["linear"], ["zoom"], 14, 3.5 + offset, 16, 4.5 + offset, 19, 6.5 + offset];
}

const NONE = { type: "FeatureCollection" as const, features: [] as unknown[] };
const asBox = (b: BoxInput): Box => (Array.isArray(b) ? { west: b[0], south: b[1], east: b[2], north: b[3] } : (b as Box));
const asArray = (b: BoxInput): [[number, number], [number, number]] => {
  const x = asBox(b);
  return [[x.west, x.south], [x.east, x.north]];
};
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const near = (a: Position, b: Position, eps = 1e-7) => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;

/** terra-draw's guidance points (corner, closing, snapping, midpoint and selection handles), which are not shapes. */
const GUIDANCE = ["edited", "selectionPoint", "midPoint", "closingPoint", "snappingPoint", "coordinatePoint"];
export function isGuidanceFeature(f: { geometry?: { type?: string }; properties?: Record<string, unknown> | null }): boolean {
  return f.geometry?.type === "Point" && GUIDANCE.some((k) => Boolean(f.properties?.[k]));
}

/** The shapes in a terra-draw snapshot, with the guidance points left out. */
export function shapesOf<T extends { geometry?: { type?: string }; properties?: Record<string, unknown> | null }>(snapshot: readonly T[]): T[] {
  return snapshot.filter((f) => !isGuidanceFeature(f));
}

function dedupe(points: Position[]): Position[] {
  const out: Position[] = [];
  for (const p of points) if (!out.length || !near(out[out.length - 1]!, p, 1e-12)) out.push([p[0], p[1]]);
  return out;
}

/**
 * Whether a finished ring is the placed corners with their order turned round: the same first corner, the rest in
 * reverse. terra-draw does this to a clockwise ring as it finishes (its right-hand rule).
 */
export function isReversedRing(ring: readonly Position[], placed: readonly Position[]): boolean {
  const n = placed.length;
  return n >= 3 && ring.length === n && ring.every((p, i) => near(p, placed[i === 0 ? 0 : n - i]!, 1e-9));
}

/**
 * The corners placed so far in a terra-draw feature: while drawing, the pointer's provisional position is left out
 * (a line carries it last; a polygon says how many are committed); a finished ring loses its closing position.
 */
export function committedPositions(f: { geometry: { type: string; coordinates: any }; properties?: Record<string, unknown> | null }): Position[] {
  const drawing = Boolean(f.properties?.currentlyDrawing);
  if (f.geometry.type === "LineString") {
    const c = f.geometry.coordinates as Position[];
    return dedupe(drawing ? c.slice(0, -1) : c);
  }
  if (f.geometry.type === "Polygon") {
    const ring = [...((f.geometry.coordinates as Position[][])[0] ?? [])];
    if (ring.length > 1 && near(ring[0]!, ring[ring.length - 1]!, 1e-12)) ring.pop();
    if (!drawing) return dedupe(ring);
    const n = f.properties?.committedCoordinateCount;
    return dedupe(typeof n === "number" ? ring.slice(0, n) : ring.slice(0, -1));
  }
  if (f.geometry.type === "Point") return [[f.geometry.coordinates[0], f.geometry.coordinates[1]]];
  return [];
}

// ---- The engine ---------------------------------------------------------------------------------------------------

export function createLiveMap(options: LiveMapOptions): LiveMap {
  const M: MapLibreModule = ((options.maplibre as { default?: MapLibreModule }).default ?? options.maplibre) as MapLibreModule;
  const coarse = Boolean(options.coarse);
  const fonts = options.fonts ?? { regular: ["Noto Sans Regular"], bold: ["Noto Sans Bold"] };
  const doc: Document | undefined = options.container.ownerDocument ?? (typeof document !== "undefined" ? document : undefined);

  let map: any = null;
  let loaded = false;
  let failed = false;
  let destroyed = false;
  let observer: ResizeObserver | undefined;
  let control: any = null;
  let attributionShown = "";
  let aerialOn = false;
  const layers: LayerSwitches = { dots: true, colour: true, reports: true, radar: true, outlook: false, warnings: false, heatmap: false };
  let storm: StormDayOnMap | null = null;
  let forecast: GeoJsonCollection | null = null;
  let warnings: GeoJsonCollection | null = null;
  let heat: GeoJsonCollection | null = null;
  let sideLengths: GeoJsonCollection | null = null;
  let current: number | null = null;
  let open: number | null = null;
  let reportMarks: Array<{ marker: any; on: boolean }> = [];
  let meMark: any = null;

  const fail = (reason: LiveMapFailure, detail?: string) => {
    if (failed || destroyed) return;
    failed = true;
    clearTimeout(timer);
    options.onFail?.(reason, detail);
  };
  const timer = setTimeout(() => {
    if (!loaded) fail("timeout", `the map did not load within ${(options.loadTimeoutMs ?? 15_000) / 1000} s`);
  }, options.loadTimeoutMs ?? 15_000);

  const minZoom = options.minZoom ?? ZOOM_LIMITS.min;
  const maxZoom = options.maxZoom ?? ZOOM_LIMITS.max;
  try {
    map = new M.Map({
      container: options.container,
      style: options.style,
      ...(options.home ? { center: options.home.center, zoom: options.home.zoom } : options.bounds ? { bounds: asArray(options.bounds) } : {}),
      minZoom,
      maxZoom,
      ...(options.maxBounds ? { maxBounds: asArray(options.maxBounds) } : {}),
      // The credit lines go in our own control below: always visible, and with no MapLibre link (§8.1).
      attributionControl: false,
      // The map box (#kit-map) is the one focus stop and owns the keys (T7); the map is never rotated or tilted.
      keyboard: false,
      dragRotate: false,
      touchPitch: false,
      pitchWithRotate: false,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    queueMicrotask(() => fail("device", detail));
  }

  // ---- Credits ----

  const visibleSources = (): Set<CreditSource> => {
    const on = new Set<CreditSource>(["street"]);
    if (aerialOn) on.add("aerial");
    if (layers.dots && options.index) on.add("buildings");
    if (storm && layers.reports && storm.reports.length) on.add("reports");
    if (storm && layers.radar && storm.radarGeo) on.add("radar");
    if (layers.outlook && forecast) on.add("outlook");
    if (layers.warnings && warnings) on.add("warnings");
    return on;
  };
  const updateAttribution = () => {
    if (!map || destroyed) return;
    const on = visibleSources();
    const lines = options.attribution.lines.flatMap((l) => (typeof l === "string" ? [l] : on.has(l.source) ? [l.html] : []));
    const html = attributionHtml(lines, options.attribution.creditsHref);
    if (html === attributionShown && control) return;
    attributionShown = html;
    if (control) map.removeControl(control);
    control = new M.AttributionControl({ compact: false, customAttribution: html });
    map.addControl(control, "bottom-right");
  };

  // ---- Layers ----

  const has = (id: string) => Boolean(map?.getLayer?.(id));
  const show = (id: string, on: boolean) => {
    if (has(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  };
  const setData = (id: string, data: unknown) => map?.getSource?.(id)?.setData?.(data ?? NONE);

  /** Where the under-label layers go: before the first layer after the style's last drawn shape (the labels). */
  const labelsStart = (): string | undefined => {
    const list: Array<{ id: string; type: string }> = map.getStyle?.()?.layers ?? [];
    let last = -1;
    list.forEach((l, i) => {
      if (l.type !== "symbol") last = i;
    });
    return list[last + 1]?.id;
  };

  const addOwnLayers = () => {
    const under = labelsStart();
    const add = (layer: Record<string, unknown>, before?: string) => map.addLayer(layer, before);
    if (!map.hasImage?.(LIVE_IDS.hatch)) map.addImage(LIVE_IDS.hatch, hatchPattern(), { pixelRatio: 1 });

    // Storm and forecast layers, under the labels and over the photo.
    map.addSource(LIVE_IDS.stored, { type: "geojson", data: options.storedArea ? storedAreaMask(options.storedArea) : NONE });
    add({ id: LIVE_IDS.storedOutside, type: "fill", source: LIVE_IDS.stored, filter: ["==", ["get", "role"], "outside"], layout: { visibility: "none" }, paint: { "fill-pattern": LIVE_IDS.hatch } }, under);
    add({ id: LIVE_IDS.storedEdge, type: "line", source: LIVE_IDS.stored, filter: ["==", ["get", "role"], "edge"], layout: { visibility: "none" }, paint: { "line-color": LOOK.slateEdge, "line-width": 1.5 } }, under);
    map.addSource(LIVE_IDS.outlook, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.outlookFill, type: "fill", source: LIVE_IDS.outlook, layout: { visibility: "none" }, paint: { "fill-color": ["coalesce", ["get", "fill"], "#94A3B8"], "fill-opacity": 0.18 } }, under);
    add({ id: LIVE_IDS.outlookLine, type: "line", source: LIVE_IDS.outlook, layout: { visibility: "none" }, paint: { "line-color": ["coalesce", ["get", "stroke"], "#64748B"], "line-width": 1.5 } }, under);
    map.addSource(LIVE_IDS.warnings, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.warningsFill, type: "fill", source: LIVE_IDS.warnings, layout: { visibility: "none" }, paint: { "fill-color": LOOK.warning, "fill-opacity": 0.12 } }, under);
    add({ id: LIVE_IDS.warningsLine, type: "line", source: LIVE_IDS.warnings, layout: { visibility: "none" }, paint: { "line-color": LOOK.warning, "line-width": 1.5 } }, under);
    map.addSource(LIVE_IDS.noCoverage, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.noCoverageFill, type: "fill", source: LIVE_IDS.noCoverage, layout: { visibility: "none" }, paint: { "fill-pattern": LIVE_IDS.hatch, "fill-antialias": false } }, under);
    map.addSource(LIVE_IDS.radar, { type: "geojson", data: NONE });
    LIVE_IDS.radarBands.forEach((id, band) =>
      add({ id, type: "fill", source: LIVE_IDS.radar, filter: ["==", ["get", "band"], band], layout: { visibility: "none" }, paint: { "fill-color": LOOK.slate, "fill-opacity": LOOK.bandOpacity[band], "fill-antialias": false } }, under),
    );
    map.addSource(LIVE_IDS.radarEdge, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.radarEdgeLine, type: "line", source: LIVE_IDS.radarEdge, layout: { visibility: "none" }, paint: { "line-color": LOOK.slateEdge, "line-width": 1.5, "line-dasharray": [4, 2.67] } }, under);
    map.addSource(LIVE_IDS.heat, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.heatLayer, type: "heatmap", source: LIVE_IDS.heat, layout: { visibility: "none" }, paint: heatmapPaint() }, under);

    // The building index, over everything in the style: bubbles to z13, dots from z14 (the footprints are the style's).
    if (options.index) {
      map.addSource(LIVE_IDS.index, { type: "geojson", data: buildingFeatures(options.index), cluster: true, clusterMaxZoom: 13, clusterRadius: 50 });
      add({
        id: LIVE_IDS.bubbles,
        type: "circle",
        source: LIVE_IDS.index,
        maxzoom: 14,
        paint: { ...clusterCirclePaint(LOOK.bubbleFill, LOOK.bubbleEdge), "circle-radius": bubbleRadius(coarse), "circle-stroke-width": 1.5, "circle-opacity": 1 },
      });
      add({
        id: LIVE_IDS.counts,
        type: "symbol",
        source: LIVE_IDS.index,
        maxzoom: 14,
        layout: { "text-field": ["number-format", ["coalesce", ["get", "point_count"], 1], { locale: "en-US" }], "text-font": fonts.bold, "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true },
        paint: { "text-color": LOOK.ink },
      });
      add({ id: LIVE_IDS.dots, type: "circle", source: LIVE_IDS.index, minzoom: 14, filter: ["!", ["has", "point_count"]], paint: { "circle-color": LOOK.dot, "circle-radius": dotRadius(), "circle-stroke-color": LOOK.white, "circle-stroke-width": 1 } });
      const ring = (id: string, offset: number, colour: string, width: number, which: number | null) =>
        add({ id, type: "circle", source: LIVE_IDS.index, minzoom: 14, filter: ["==", ["id"], which ?? -1], paint: { "circle-radius": dotRadius(offset), "circle-opacity": 0, "circle-stroke-color": colour, "circle-stroke-width": width } });
      // K10: the picked building 2 px white then 2 px ink; the open one 3 px white then 2.5 px blue.
      ring(LIVE_IDS.openHalo, 0, LOOK.white, 3, open);
      ring(LIVE_IDS.open, 3, LOOK.blue, 2.5, open);
      ring(LIVE_IDS.curHalo, 0, LOOK.white, 2, current);
      ring(LIVE_IDS.cur, 2, LOOK.ink, 2, current);
    }

    // A tapped lasso, which the engine draws itself (terra-draw's freehand mode takes drags only), in the freehand look.
    map.addSource(LIVE_IDS.lasso, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.lassoFill, type: "fill", source: LIVE_IDS.lasso, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": LOOK.blue, "fill-opacity": 0.1 } });
    add({ id: LIVE_IDS.lassoLine, type: "line", source: LIVE_IDS.lasso, filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": LOOK.blue, "line-width": 2 } });
    add({ id: LIVE_IDS.lassoCorners, type: "circle", source: LIVE_IDS.lasso, filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": LOOK.white, "circle-radius": 3, "circle-stroke-color": LOOK.ink, "circle-stroke-width": 1.5 } });

    // The outlook's labels and the side lengths sit over the dots, so they are read first.
    add({ id: LIVE_IDS.outlookLabel, type: "symbol", source: LIVE_IDS.outlook, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": fonts.regular, "text-size": 11, "text-max-width": 14 }, paint: { "text-color": "#3B4A5A", "text-halo-color": LOOK.white, "text-halo-width": 1.5 } });
    map.addSource(EDGE_LENGTH_SOURCE_ID, { type: "geojson", data: sideLengths ?? NONE });
    add(edgeLengthLayer(fonts.bold));
  };

  const applyStormData = () => {
    if (!loaded) return;
    setData(LIVE_IDS.radar, storm?.radarGeo?.bands);
    setData(LIVE_IDS.radarEdge, storm?.radarGeo?.edge);
    setData(LIVE_IDS.noCoverage, storm?.radarGeo?.noCoverage);
  };

  const applyLayers = () => {
    if (!loaded || destroyed) return;
    const dots = layers.dots && Boolean(options.index);
    for (const id of [LIVE_IDS.bubbles, LIVE_IDS.counts, LIVE_IDS.dots, LIVE_IDS.curHalo, LIVE_IDS.cur, LIVE_IDS.openHalo, LIVE_IDS.open]) show(id, dots);
    const radar = Boolean(storm && layers.radar && storm.radarGeo);
    for (const id of [...LIVE_IDS.radarBands, LIVE_IDS.radarEdgeLine, LIVE_IDS.noCoverageFill]) show(id, radar);
    const stored = Boolean(storm && options.storedArea && (layers.reports || layers.radar));
    show(LIVE_IDS.storedOutside, stored);
    show(LIVE_IDS.storedEdge, stored);
    const outlookOn = Boolean(forecast && layers.outlook);
    for (const id of [LIVE_IDS.outlookFill, LIVE_IDS.outlookLine, LIVE_IDS.outlookLabel]) show(id, outlookOn);
    show(LIVE_IDS.warningsFill, Boolean(warnings && layers.warnings));
    show(LIVE_IDS.warningsLine, Boolean(warnings && layers.warnings));
    show(LIVE_IDS.heatLayer, Boolean(heat && layers.heatmap));
    if (options.aerialLayerId) show(options.aerialLayerId, aerialOn);
    const marks = Boolean(storm && layers.reports);
    for (const m of reportMarks) {
      if (marks && !m.on) m.marker.addTo(map);
      if (!marks && m.on) m.marker.remove();
      m.on = marks;
    }
    updateAttribution();
  };

  // ---- Marks (DOM buttons in the pinned kit classes) ----

  const markButton = (cls: string, text: string, label: string, onPress: (el: HTMLElement) => void, popup?: string): HTMLElement | null => {
    if (!doc) return null;
    const el = doc.createElement("button");
    el.setAttribute("type", "button");
    el.className = cls;
    el.textContent = text;
    el.setAttribute("aria-label", label);
    if (popup) el.setAttribute("aria-haspopup", popup);
    el.addEventListener("click", (ev: Event) => {
      ev.stopPropagation();
      onPress(el);
    });
    return el;
  };

  const buildReportMarks = () => {
    for (const m of reportMarks) if (m.on) m.marker.remove();
    reportMarks = [];
    if (!storm || !map) return;
    for (const r of storm.reports) {
      const el = markButton(`kit-mark sv-f pg-rep${windMarked(r) ? " is-w58" : ""}`, reportLetter(r), reportAria(r, storm.day ?? stormDayOf(reportInstant(r))), (b) => options.onReport?.(r.id, b), "dialog");
      if (!el) continue;
      el.dataset.report = r.id;
      reportMarks.push({ marker: new M.Marker({ element: el, anchor: "center" }).setLngLat([r.lon, r.lat]), on: false });
    }
  };

  // ---- The view ----

  const bounds = (): Box | null => {
    const b = map?.getBounds?.();
    return b ? { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() } : null;
  };
  const emitView = () => {
    if (!map || destroyed || failed) return;
    const b = bounds();
    if (!b) return;
    const c = map.getCenter();
    const zoom = map.getZoom();
    options.onView?.({
      center: [c.lng, c.lat],
      zoom,
      band: bandOf(zoom),
      pointsInView: layers.dots && options.index ? countInBox(options.index, b) : 0,
      bounds: b,
      outsideStoredArea: options.storedArea ? viewLeavesStoredArea(b, options.storedArea) : false,
    });
  };

  // ---- Drawing (terra-draw, the spike's rules) ----

  let tool: Tool = "select";
  let draw: any = null;
  let drawLoading: Promise<any> | null = null;
  let shapeId: string | number | null = null;
  let sent: Position[] = [];
  let sentDone = false;
  let busy = 0;
  let lastFinish: { at: number; vertices: Position[] } | null = null;

  const emit = (event: ToolEvent) => options.onDraw?.(event);
  const quiet = <T>(fn: () => T): T => {
    busy++;
    try {
      return fn();
    } finally {
      busy--;
    }
  };
  /** Runs a store change after terra-draw's own event has finished, never inside it. */
  const later = (fn: () => void) =>
    queueMicrotask(() => {
      if (destroyed || !draw) return;
      try {
        quiet(fn);
      } catch {
        // The shape it meant to tidy is already gone: nothing to do.
      }
    });
  /** How far apart two positions are on the screen, in pixels; with no projection, 0 for the same place, else Infinity. */
  const pxApart = (a: Position, b: Position): number => {
    const pa = map?.project?.(a);
    const pb = map?.project?.(b);
    return pa && pb ? Math.hypot(pa.x - pb.x, pa.y - pb.y) : near(a, b) ? 0 : Infinity;
  };
  /**
   * A double-click (or double-tap) on a corner: its first click closes the shape, as any click within CLOSE_PX of the
   * first or last corner does, and its second click starts a stray one-point shape where the pointer is. That is near
   * a corner, not on it: within the closing distance, plus a finger's width for the second click's own wander.
   */
  const strayPx = CLOSE_PX + (coarse ? 30 : 22);
  const isStray = (p: Position) => Boolean(lastFinish && now() - lastFinish.at < STRAY_MS && lastFinish.vertices.some((v) => pxApart(v, p) <= strayPx));

  /** Draws the lasso the engine holds itself (tapped, or a dragged one after Undo corner); terra-draw draws a dragged one. */
  const renderLasso = () => {
    if (!loaded || destroyed) return;
    setData(LIVE_IDS.lasso, tool === "lasso" && shapeId === null && sent.length ? drawingFeatures({ tool: "lasso", points: sent, done: sentDone, problem: null }) : NONE);
  };
  const resetSync = () => {
    shapeId = null;
    sent = [];
    sentDone = false;
    lastFinish = null;
    renderLasso();
  };
  const startsWith = (long: Position[], short: Position[]) => short.length <= long.length && short.every((p, i) => near(p, long[i]!, 1e-12));
  /** Tells the reducer the corners now placed: taps for new ones, undos for removed ones, or a fresh start. */
  const syncPoints = (points: Position[]) => {
    if (!sentDone && startsWith(points, sent)) for (const p of points.slice(sent.length)) emit({ type: "tap", at: p });
    else if (!sentDone && startsWith(sent, points)) for (let i = points.length; i < sent.length; i++) emit({ type: "undo" });
    else {
      if (sent.length) emit({ type: "escape" });
      for (const p of points) emit({ type: "tap", at: p });
    }
    sent = points;
    sentDone = false;
  };
  /** One shape at a time: removes every finished shape but the current one (a shape still being drawn is the mode's). */
  const removeOthers = () => {
    const ids = shapesOf(draw.getSnapshot() as any[])
      .filter((f) => f.id !== shapeId && !f.properties?.currentlyDrawing)
      .map((f) => f.id);
    if (ids.length) draw.removeFeatures(ids);
  };
  /** Removes every finished terra-draw shape: a lasso drawn before, when a new one starts. */
  const dropShapes = () => {
    if (draw)
      quiet(() => {
        const ids = shapesOf(draw.getSnapshot() as any[])
          .filter((f) => !f.properties?.currentlyDrawing)
          .map((f) => f.id);
        if (ids.length) draw.removeFeatures(ids);
      });
    shapeId = null;
  };
  const resetMode = () => {
    draw.setMode("static");
    draw.setMode(TERRA_DRAW_MODE[tool]);
  };

  // ---- The lasso's tapped corners (T17: "or tap corners and double-tap") ----

  const finishLasso = () => {
    sentDone = true;
    lastFinish = { at: now(), vertices: sent.slice() };
    renderLasso();
    emit({ type: "finish" });
  };

  /**
   * A tap on the map with the lasso. terra-draw's freehand mode ignores taps, so the engine takes them as corners the
   * way terra-draw's polygon mode does for Measure area. Once there are three corners, a tap within CLOSE_PX of the
   * last corner (the second tap of a double-tap) or of the first closes the lasso; before that, a tap that close to the
   * last corner adds nothing, so a double-tap never leaves a doubled corner. Any other tap adds a corner. A tap after a
   * finished lasso starts a new one, unless it is a double-click's stray.
   */
  const lassoTap = (at: Position) => {
    if (sentDone) {
      if (isStray(at)) return;
      dropShapes();
      sent = [];
      sentDone = false;
      lastFinish = null;
    }
    const n = sent.length;
    if (n && pxApart(sent[n - 1]!, at) <= CLOSE_PX) {
      if (n >= 3) finishLasso();
      return;
    }
    if (n >= 3 && pxApart(sent[0]!, at) <= CLOSE_PX) {
      finishLasso();
      return;
    }
    sent = [...sent, [at[0], at[1]]];
    renderLasso();
    emit({ type: "tap", at });
  };

  const onChange = (ids: Array<string | number>, type: string) => {
    if (busy || !draw || destroyed || type === "styling") return;
    const mode = TERRA_DRAW_MODE[tool];
    const shape = TOOL_SHAPE[tool];
    if (mode === "static" || (shape !== "line" && shape !== "ring") || tool === "lasso") return;
    for (const id of ids) {
      const f = draw.getSnapshotFeature(id);
      if (!f) {
        if (id === shapeId) {
          shapeId = null;
          syncPoints([]);
        }
        continue;
      }
      if (isGuidanceFeature(f) || f.properties?.mode !== mode || !f.properties?.currentlyDrawing) continue;
      const points = committedPositions(f);
      if (id !== shapeId) {
        // A double-click's stray one-point shape, just after a finish and near a corner (isStray): drop it, so the
        // finished shape stays and the reducer hears nothing.
        if (points.length === 1 && isStray(points[0]!)) {
          later(resetMode);
          continue;
        }
        later(removeOthers);
        shapeId = id;
        sentDone = true; // a new shape: the reducer starts afresh
      }
      syncPoints(points);
      options.onDrawLive?.(dedupe(f.geometry.type === "Polygon" ? (f.geometry.coordinates[0] as Position[]).slice(0, -1) : (f.geometry.coordinates as Position[])), tool);
    }
  };

  const onFinish = (id: string | number, context: { mode?: string } | undefined) => {
    if (busy || !draw || destroyed) return;
    const mode = TERRA_DRAW_MODE[tool];
    if (context?.mode !== mode) return;
    const f = draw.getSnapshotFeature(id);
    if (!f) return;
    if (tool === "lasso") {
      const path = committedPositions(f);
      // A tap's jitter, not a drag: the map's click event adds the corner, so this scrap goes and nothing is sent.
      if (path.length < 3 || path.every((p) => pxApart(path[0]!, p) <= TAP_SLOP_PX)) {
        later(() => draw.removeFeatures([id]));
        return;
      }
      // A drag replaces any lasso drawn before it, tapped or dragged.
      shapeId = id;
      later(removeOthers);
      // The corners the reducer keeps from this path (the same thinning, so Undo corner removes the same corner).
      sent = simplify(path, LASSO_TOLERANCE_M);
      sentDone = true;
      // No double-click made it, so the next tap is never a stray.
      lastFinish = null;
      renderLasso();
      emit({ type: "drag", path });
      return;
    }
    if (id !== shapeId) later(removeOthers);
    if (tool === "pin") {
      shapeId = id;
      sent = committedPositions(f);
      sentDone = true;
      if (sent[0]) emit({ type: "tap", at: sent[0] });
      return;
    }
    if (id !== shapeId) {
      shapeId = id;
      sentDone = true;
    }
    const points = committedPositions(f);
    // terra-draw turns a clockwise ring round as it finishes (its right-hand rule): the same corners, the first kept
    // and the rest reversed. The reducer keeps them in the order they were placed, so Undo corner removes the last
    // corner placed, and a ring reads the same however it was finished.
    if (!(TOOL_SHAPE[tool] === "ring" && !sentDone && isReversedRing(points, sent))) syncPoints(points);
    emit({ type: "finish" });
    sentDone = true;
    lastFinish = { at: now(), vertices: sent.slice() };
  };

  const loadDraw = (): Promise<TerraDrawModules> => {
    const given = options.terraDraw;
    if (typeof given === "function") return given();
    if (given) return Promise.resolve(given);
    return Promise.all([import("terra-draw"), import("terra-draw-maplibre-gl-adapter")]).then(([core, adapter]) => ({ core, adapter }) as unknown as TerraDrawModules);
  };

  const ensureDraw = (): Promise<any> => {
    if (draw) return Promise.resolve(draw);
    drawLoading ??= loadDraw().then(({ core, adapter }) => {
      if (destroyed || !map) throw new Error("the map is gone");
      const ink = LOOK.ink;
      const blue = LOOK.blue;
      const white = LOOK.white;
      const corner = { closingPointColor: white, closingPointOutlineColor: ink, closingPointWidth: 4, closingPointOutlineWidth: 2, coordinatePointColor: white, coordinatePointOutlineColor: ink, coordinatePointWidth: 3, coordinatePointOutlineWidth: 1.5 };
      const d = new core.TerraDraw({
        adapter: new adapter.TerraDrawMapLibreGLAdapter({ map, coordinatePrecision: 9 }),
        modes: [
          // Keys belong to the map box (railKeyEvent), so terra-draw's own Esc and Enter are off. The closing distance
          // is given, not left to the default, so the stray guard and the lasso's taps use the same one.
          new core.TerraDrawLineStringMode({ editable: true, keyEvents: null, pointerDistance: CLOSE_PX, styles: { lineStringColor: ink, lineStringWidth: 2.5, ...corner } }),
          new core.TerraDrawPolygonMode({ editable: true, keyEvents: null, pointerDistance: CLOSE_PX, styles: { fillColor: blue, fillOpacity: 0.12, outlineColor: blue, outlineWidth: 2, ...corner } }),
          new core.TerraDrawFreehandMode({ drawInteraction: "click-drag", autoCloseTimeout: 0, keyEvents: null, styles: { fillColor: blue, fillOpacity: 0.1, outlineColor: blue, outlineWidth: 2 } }),
          new core.TerraDrawPointMode({ editable: true, styles: { pointColor: blue, pointOutlineColor: white, pointWidth: 6, pointOutlineWidth: 2 } }),
        ],
        // Undo while drawing only (drawUndo). The session level is left out: drawUndo never reaches it, and it would
        // keep a copy of every finished, added and removed shape for the map's life, with no stack limit.
        undoRedo: { modeLevel: new core.TerraDrawModeUndoRedo() },
      });
      d.on("change", onChange);
      d.on("finish", onFinish);
      d.start();
      draw = d;
      return d;
    });
    return drawLoading;
  };

  const applyTool = () => {
    if (!loaded || destroyed || failed) return;
    const mode = TERRA_DRAW_MODE[tool];
    if (mode === "static") {
      if (draw)
        quiet(() => {
          draw.setMode("static");
          draw.clear();
        });
      return;
    }
    ensureDraw()
      .then((d) => {
        if (destroyed || TERRA_DRAW_MODE[tool] !== mode) return;
        quiet(() => {
          d.setMode("static");
          d.clear();
          d.setMode(mode);
        });
      })
      .catch((error) => {
        drawLoading = null;
        if (!destroyed) options.onDrawFail?.(error);
      });
  };

  const drawingNow = () => Boolean(draw && shapeId !== null && draw.getModeState?.() === "drawing");

  // ---- Map events ----

  if (map) {
    const canvas = map.getCanvas?.();
    canvas?.setAttribute?.("tabindex", "-1");
    canvas?.setAttribute?.("aria-hidden", "true");
    map.touchZoomRotate?.disableRotation?.();
    updateAttribution();
    map.on("load", () => {
      if (destroyed || failed) return;
      loaded = true;
      clearTimeout(timer);
      try {
        addOwnLayers();
      } catch (error) {
        fail("style", error instanceof Error ? error.message : String(error));
        return;
      }
      applyStormData();
      setData(LIVE_IDS.outlook, forecast);
      buildReportMarks();
      applyLayers();
      if (tool !== "select") applyTool();
      renderLasso();
      options.onReady?.();
      emitView();
    });
    map.on("moveend", emitView);
    map.on("click", (e: any) => {
      if (!e?.lngLat || destroyed || failed) return;
      const at: Position = [e.lngLat.lng, e.lngLat.lat];
      // MapLibre sends a click only for a press that did not move, so a lasso drag never arrives here.
      if (tool === "lasso") {
        if (loaded) lassoTap(at);
        return;
      }
      if (tool !== "select") return;
      const px = { x: e.point.x, y: e.point.y };
      options.onTap?.({ at, px, band: bandOf(map.getZoom()), hit: pickAt(px) });
    });
    map.on("error", (e: any) => {
      if (destroyed) return;
      const text = String(e?.error?.message ?? e?.message ?? "");
      if (/webgl/i.test(text)) fail("device", text);
      // Before load, only a source that fails (a source id, no tile) takes the map down, as in MapView.tsx. Sprite,
      // glyph and image errors carry no source id and leave the map working; a map that never loads still meets the
      // 15 s timer.
      else if (!loaded && e?.sourceId && !e?.tile) fail("style", text || `the ${e.sourceId} source failed before the map loaded`);
      else if (loaded && e?.tile) options.onTileTrouble?.();
    });
    map.on("webglcontextlost", () => fail("context", "the WebGL context was lost"));
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => map?.resize?.());
      observer.observe(options.container);
    }
  }

  // ---- Methods ----

  function pickAt(px: { x: number; y: number }, radius = coarse ? 30 : 22): PickHit | null {
    if (!loaded || !map) return null;
    const ids = [LIVE_IDS.dots, LIVE_IDS.bubbles].filter(has);
    if (!ids.length) return null;
    const hits: any[] = map.queryRenderedFeatures([[px.x - radius, px.y - radius], [px.x + radius, px.y + radius]], { layers: ids }) ?? [];
    let best: { f: any; d: number } | null = null;
    for (const f of hits) {
      if (f?.geometry?.type !== "Point") continue;
      const p = map.project(f.geometry.coordinates);
      const d = Math.hypot(p.x - px.x, p.y - px.y);
      if (d <= radius && (!best || d < best.d)) best = { f, d };
    }
    if (!best) return null;
    const at: Position = [best.f.geometry.coordinates[0], best.f.geometry.coordinates[1]];
    const layer = best.f.layer?.id;
    if (layer === LIVE_IDS.dots && !best.f.properties?.point_count) return { kind: "building", id: Number(best.f.id), at };
    return { kind: "cluster", at, count: Number(best.f.properties?.point_count ?? 1), clusterId: best.f.properties?.cluster_id ?? null };
  }

  const handle: LiveMap = {
    zoom: () => map?.getZoom?.() ?? 0,
    zoomIn: () => map?.zoomIn?.({ duration: 250 }),
    zoomOut: () => map?.zoomOut?.({ duration: 250 }),
    easeToBand(band, around) {
      map?.easeTo?.({ zoom: bandEntryZoom(band), ...(around ? { center: around } : {}), duration: 300 });
    },
    easeTo(center, zoom) {
      map?.easeTo?.({ center, ...(zoom === undefined ? {} : { zoom }), duration: 300 });
    },
    home() {
      if (options.home) map?.easeTo?.({ center: options.home.center, zoom: options.home.zoom, duration: 300 });
      else if (options.bounds) map?.fitBounds?.(asArray(options.bounds), { duration: 300 });
    },
    panBy(dx, dy) {
      map?.panBy?.([dx, dy], { duration: 200 });
    },
    setAerial(on) {
      aerialOn = on;
      applyLayers();
      if (!loaded) updateAttribution();
    },
    setLayers(patch) {
      Object.assign(layers, patch);
      applyLayers();
      emitView();
    },
    setStormDay(day) {
      storm = day;
      applyStormData();
      buildReportMarks();
      applyLayers();
    },
    setOutlook(collection) {
      forecast = collection;
      if (loaded) setData(LIVE_IDS.outlook, collection);
      applyLayers();
    },
    setWarnings(collection) {
      warnings = collection;
      if (loaded) setData(LIVE_IDS.warnings, collection);
      applyLayers();
    },
    setHeatmap(collection) {
      heat = collection;
      if (loaded) setData(LIVE_IDS.heat, collection);
      applyLayers();
    },
    setTool(next) {
      if (next === tool) return;
      tool = next;
      resetSync();
      // The lasso's Shift+drag would start a box zoom (the spike); every other tool keeps it.
      if (next === "lasso") map?.boxZoom?.disable?.();
      else map?.boxZoom?.enable?.();
      applyTool();
    },
    drawUndo() {
      if (tool === "lasso") {
        // The engine holds the lasso's corners (tapped, or those a drag was thinned to, as the reducer thins it): the
        // last one goes, and a dragged lasso becomes the engine's own drawing, one corner shorter and open again.
        if (sent.length) {
          if (shapeId !== null) dropShapes();
          sent = sent.slice(0, -1);
          sentDone = false;
          lastFinish = null;
          renderLasso();
        }
        emit({ type: "undo" });
        return;
      }
      const shape = TOOL_SHAPE[tool];
      if (draw && (shape === "line" || shape === "ring")) {
        if (drawingNow()) {
          // terra-draw's own undo removes the last corner, and its change event tells the reducer. If it has nothing
          // to undo, nothing is sent, so the reducer and the drawing keep the same corners.
          draw.undo();
          return;
        }
        if (shapeId !== null && sent.length) {
          const left = sent.slice(0, -1);
          quiet(() => {
            if (left.length >= (shape === "line" ? 2 : 3)) draw.updateFeatureGeometry(shapeId, shape === "line" ? { type: "LineString", coordinates: left } : { type: "Polygon", coordinates: [[...left, left[0]]] });
            else {
              draw.removeFeatures([shapeId]);
              shapeId = null;
            }
          });
          sent = left;
          sentDone = false;
        }
      }
      emit({ type: "undo" });
    },
    drawFinish() {
      if (tool === "lasso") {
        if (!sentDone) finishLasso();
        else emit({ type: "finish" });
        return;
      }
      const shape = TOOL_SHAPE[tool];
      if (draw && drawingNow() && (shape === "line" || shape === "ring")) {
        const f = draw.getSnapshotFeature(shapeId);
        const points = f ? committedPositions(f) : sent;
        if (points.length >= (shape === "line" ? 2 : 3)) {
          const mode = TERRA_DRAW_MODE[tool];
          quiet(() => {
            draw.setMode("static");
            draw.setMode(mode);
            const [result] = draw.addFeatures([{ type: "Feature", properties: { mode }, geometry: shape === "line" ? { type: "LineString", coordinates: points } : { type: "Polygon", coordinates: [[...points, points[0]]] } }]) ?? [];
            shapeId = result?.valid ? result.id : null;
          });
          syncPoints(points);
          emit({ type: "finish" });
          sentDone = true;
          lastFinish = { at: now(), vertices: points.slice() };
          return;
        }
        syncPoints(points);
      }
      emit({ type: "finish" });
      sentDone = true;
    },
    drawCancel() {
      if (draw && TERRA_DRAW_MODE[tool] !== "static")
        quiet(() => {
          draw.setMode("static");
          draw.clear();
          draw.setMode(TERRA_DRAW_MODE[tool]);
        });
      resetSync();
      emit({ type: "escape" });
    },
    clearDrawing() {
      if (draw) quiet(() => draw.clear());
      resetSync();
    },
    setSideLengths(collection) {
      sideLengths = collection;
      if (loaded) setData(EDGE_LENGTH_SOURCE_ID, collection);
    },
    setCurrent(id) {
      current = id;
      for (const l of [LIVE_IDS.curHalo, LIVE_IDS.cur]) if (has(l)) map.setFilter(l, ["==", ["id"], id ?? -1]);
    },
    setOpen(id) {
      open = id;
      for (const l of [LIVE_IDS.openHalo, LIVE_IDS.open]) if (has(l)) map.setFilter(l, ["==", ["id"], id ?? -1]);
    },
    pickAt,
    pointsInView() {
      const b = bounds();
      return b && layers.dots && options.index ? buildingsInBox(options.index, b) : [];
    },
    showMe(at) {
      meMark?.remove?.();
      meMark = null;
      if (!at || !map) return;
      const el = markButton("kit-mark sv-f pg-me", "", "Your position. Shown, never stored or sent", (b) => options.onMe?.(b));
      if (el) meMark = new M.Marker({ element: el, anchor: "center" }).setLngLat(at).addTo(map);
    },
    project(at) {
      const p = map?.project?.(at);
      return p ? { x: p.x, y: p.y } : null;
    },
    unproject(px) {
      const l = map?.unproject?.([px.x, px.y]);
      return l ? [l.lng, l.lat] : null;
    },
    resize: () => map?.resize?.(),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(timer);
      observer?.disconnect();
      for (const m of reportMarks) if (m.on) m.marker.remove();
      reportMarks = [];
      meMark?.remove?.();
      // The spike's order: drawing off first (static), and only then stop.
      try {
        if (draw?.enabled) {
          draw.setMode("static");
          draw.stop();
        }
      } catch {
        // terra-draw already stopped with the map: nothing left to release.
      }
      try {
        map?.remove?.();
      } catch {
        // A map that failed to start may have nothing to remove.
      }
      map = null;
    },
    map: () => map,
  };
  return handle;
}
