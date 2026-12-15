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
 *   storm area hatched; storm reports as the pinned round marks (DOM buttons), spread apart and kept clear of the
 *   controls laid over the map, never moved more than a screen's cap in their radius (MARK_MOVE_RADII on the phone,
 *   RAIL_MOVE_RADII beside the rail; past that a mark is hidden at its point), and hidden at their points under the
 *   layers a screen names as cover (the phone's stack), never shown part under one, with no count bubble under either
 *   (K11, setKeepClear); the heatmap; the side lengths;
 * - the drawing tools through terra-draw, mapped to Rooftec's tool reducer events (app/map/tools.ts), following the
 *   terra-draw spike of 2026-11-28 on MapLibre 6.16.0; the lasso takes a drag (terra-draw's freehand mode) or tapped
 *   corners (drawn by the engine itself, since freehand mode takes drags only), as its hint says (T17). A finger's
 *   gesture (MT5, P10, decided per gesture: lassoGesture) takes tapped corners only: terra-draw is put in its static
 *   mode as the finger touches, so a one-finger drag pans the map, and double-tap zoom is off while it taps; a mouse or
 *   a pen keeps the freehand drag. A coarse primary pointer (setCoarse, which follows the screen's media query) sets
 *   the 44 px bubbles and marks, the 30 px finger and the lasso's start;
 * - job pins (Carson, 2026-11-29, decision register part G): each job's pinned step badge (rts-<step>) and P-number
 *   digits as a DOM button on its point, laid out with the report marks (K11: spread apart by their boxes, kept clear
 *   of the controls, hidden under a cover; pins are marks), with no count bubble drawn under one; an approximate spot
 *   carries a dashed outline and a "≈" tag; a pin keeps its button while only its selection or name changes (focus
 *   stays on it); setPins, onPin;
 * - storm opportunity leads (part G): one point per building in the pinned Opportunity Leads blue, counted in blue
 *   bubbles to z13 (the gray building bubbles step aside while they show: one number per place), blue ring dots with a
 *   white middle to z15 (never a filled dot like an Interested door) and the binoculars badge with its blue S disc from
 *   z16, the open building's badge ringed; never drawn under the controls laid over the map or under a job pin (K11);
 *   a tap on one picks its building; setOpportunities;
 * - failure: a 15 s load timer, a WebGL error, a source that fails before load and a lost WebGL context all call
 *   onFail. Sprite, glyph and image errors never take the map down, as in MapView.tsx.
 */

import { attributionHtml, type CreditSource } from "./credits";
import { EDGE_LENGTH_SOURCE_ID, edgeLengthLayer } from "./geolibre/edge-lengths";
import { clusterCirclePaint, heatmapPaint } from "./geolibre/paint";
import { simplify, type Position } from "./geometry";
import { OPPORTUNITY_COLOUR, STORM_LETTER, stepBadge } from "./layers";
import { buildingFeatures, buildingsInBox, countInBox, type BuildingPoints, type PointMask } from "./pack";
import { reportAria, reportLetter, windMarked, storedAreaMask, viewLeavesStoredArea, type RadarBands, type StormPoint } from "./storm-day";
import { drawingFeatures, LASSO_TOLERANCE_M, lassoGesture, lassoInput, TOOL_SHAPE, type Tool, type ToolEvent } from "./tools";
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
  /**
   * "Canvass status colors" (O5): on, the dots take the door-status colour (K2), which is "Not visited" (#9AA6B3) for
   * every building of the index, since the index carries no door result; off, every dot turns #7C8794. One gray either way.
   */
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
  /** "My properties": the job pins (part G, 2026-11-29), on by default. */
  pins: boolean;
  /** The storm opportunity leads (part G, 2026-11-29), on by default; they show while setOpportunities holds some. */
  opportunities: boolean;
}

/** One job pin (Carson, 2026-11-29, decision register part G): a job at its place, badged by its pipeline step. */
export interface JobPinOnMap {
  /** The P-number. */
  id: string;
  at: Position;
  /** The step the board holds now (one of the twelve), or null for a job counted in no step (the pinned rts-none). */
  step: string | null;
  /** The digits under the badge (the P-number without "P-"). */
  digits: string;
  /** The pin's spoken name (layers.ts jobPinLabel). */
  label: string;
  /** An approximate spot (the address was not found): the pinned draft ring. */
  approximate: boolean;
  /** The picked pin: a dark ink ring (never the opportunity blue). */
  selected?: boolean;
  /** The tooltip on hover and focus: the P-number and the step's name ("P-1035 · Paid"). */
  title?: string;
}

export interface StormDayOnMap {
  /** The storm day (YYYY-MM-DD). The marks' words name when each report came in, its own date and time (reportWhen). */
  day?: string;
  /** The report points to draw: storm-day.ts reportsShown() decides which. */
  reports: readonly StormPoint[];
  /**
   * The radar estimate binned by radarBandCells(), or several days' maximum (radarDaysMerge), or null when none is
   * stored. A band feature with a `dayTag` property is labelled on the map with it: the day its value came from (S2).
   */
  radarGeo: RadarBands | null;
  /**
   * Several storm days on the map (S2, 2026-11-29): each storm day (YYYY-MM-DD) and its short tag ("Jul 9"). Each
   * report's mark then names its storm day (StormPoint.day) in its label and title, and carries the tag as data-day,
   * which the screen's style shows beside the mark. Left out with one day: the marks are as before.
   */
  tags?: Readonly<Record<string, string>>;
  /** The area's IANA time zone for the marks' times (A60e); left out: America/Chicago, as before. */
  timeZone?: string;
}

export interface GeoJsonCollection {
  type: "FeatureCollection";
  features: readonly unknown[];
}

/** A rectangle in the map container's pixels: a control laid over the map (the tool cluster, the rail). */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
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
  /** A coarse pointer: 44 px bubbles and a 30 px finger (T7), against 22 px. It can change later (setCoarse). */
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
  /** A job pin was pressed (setPins). */
  onPin?: (id: string, element: HTMLElement) => void;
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
  /**
   * A press on the map with the lasso, with the input its pointer gives the gesture (lassoGesture: "taps" for a finger,
   * "drag-or-taps" for a mouse or a pen), so the screen's hint can follow the pointer in use (MT5's second check).
   */
  onLassoInput?: (input: "taps" | "drag-or-taps") => void;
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
  /**
   * Fits the map to bounds [west, south, east, north] (UX review 5 and 8: a group's buildings, a day's opportunity
   * leads), padded by `padding` px on each side (more on the side of a control), never past `maxZoom` (default 16).
   */
  fitTo(box: readonly [number, number, number, number], opts?: { padding?: { top: number; right: number; bottom: number; left: number }; maxZoom?: number }): void;
  home(): void;
  /** Pans by pixels (the T7 keys pan 15% of the box), over 200 ms unless given (0 jumps, for reduced motion). */
  panBy(dx: number, dy: number, durationMs?: number): void;
  setAerial(on: boolean): void;
  setLayers(patch: Partial<LayerSwitches>): void;
  /** The storm day's reports and radar estimate (a reports day and its radar), or null to take the day off. */
  setStormDay(day: StormDayOnMap | null): void;
  /**
   * The building points a filter keeps (the storm filter, S4, 2026-11-29: a value per point, non-zero to keep it), or
   * null for every point. The dots and count bubbles, pickAt, the view's count and pointsInView follow it; each point
   * keeps its own id.
   */
  setIndexMask(keep: PointMask): void;
  /**
   * The storm outlook's areas (storm-day.ts outlookFeatures()), or null. A forecast is its own class (R2) and its own
   * Layers row (O17), so it shows with no storm day and stays when the day is taken off.
   */
  setOutlook(collection: GeoJsonCollection | null): void;
  setWarnings(collection: GeoJsonCollection | null): void;
  setHeatmap(collection: GeoJsonCollection | null): void;
  /** The job pins (part G, 2026-11-29), or null for none. Shown while the pins layer is on (LayerSwitches.pins). */
  setPins(pins: readonly JobPinOnMap[] | null): void;
  /**
   * The storm opportunity leads to draw (layers.ts opportunityFeatures: one point per building, its id the building's),
   * or null for none. Shown while the opportunities layer is on.
   */
  setOpportunities(collection: GeoJsonCollection | null): void;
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
  /**
   * The controls laid over the map (K11, with the rail treated like the cluster): count bubbles under them are left
   * out, and report marks are spread clear of them and of each other, never more than `moveRadii` of a mark's radius
   * (placeMark; RAIL_MOVE_RADII when not given, MARK_MOVE_RADII on the phone). `cover` names layers laid over the map
   * that marks never move round (the phone's stack, MT5): a mark whose point is under one stays at its point, hidden
   * behind it, one whose point is just beside one moves out from under its edge, and no count bubble shows under it
   * either. `wholeOnly` (a coarse pointer, the phone; P3): a mark that would still lie partly under a control is hidden
   * at its point too. Rectangles in the container's pixels.
   */
  setKeepClear(rects: readonly ScreenRect[], opts?: { cover?: readonly ScreenRect[]; moveRadii?: number; wholeOnly?: boolean }): void;
  /**
   * A coarse primary pointer, or not (the screen's `(pointer: coarse)`, as it changes: a 2-in-1 folded, DevTools'
   * touch emulation): the 44 px bubbles and marks, the 30 px finger and the lasso's start follow it. A lasso gesture
   * still goes by its own pointer (lassoGesture).
   */
  setCoarse(coarse: boolean): void;
  /**
   * Sources whose data the screen shows in the map box outside their layer (a lasso's count of the building index while
   * the dots are off), so their credit line stays shown (R4).
   */
  setCreditsInUse(sources: readonly CreditSource[]): void;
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
  /** Maps.css .is-nocol .kit-dot: every dot while Canvass status colors are off (O5). */
  dot: "#7C8794",
  /** K2 "Not visited" (.kit-s0): a building with no door result, while Canvass status colors are on. */
  notVisited: "#9AA6B3",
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
  bubbleShadow: "rt-index-shadow",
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
  /** The day each band's value came from, with several storm days on (S2): the features' dayTag. */
  radarDays: "rt-radar-days",
  /** The edges between the areas of different days of origin, with several storm days on (S2). */
  radarDayEdge: "rt-radar-dayedge",
  radarDayEdgeLine: "rt-radar-dayedge-line",
  noCoverage: "rt-nocov",
  noCoverageFill: "rt-nocov-fill",
  /** The day or days unknown in a cross-hatched area, with several storm days on (S2): the features' dayTag. */
  noCoverageDays: "rt-nocov-days",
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
  /** The cross-hatch for cells a chosen day leaves unknown (−3 or another value; S2), apart from the outside hatch. */
  crossHatch: "rt-hatch-x",
  /** Storm opportunity leads (part G, 2026-11-29): bubbles to z13, dots to z15, badges from z16. */
  opp: "rt-opp",
  oppBubbles: "rt-opp-bubbles",
  oppCounts: "rt-opp-counts",
  oppDots: "rt-opp-dots",
  oppBadges: "rt-opp-badges",
  oppBadge: "rt-opp-badge",
  /** The open building's opportunity badge, ringed (UX review 12). */
  oppSel: "rt-opp-sel",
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
/**
 * MapLibre sends a click for any press released within its click tolerance (3 px) of where it was pressed: it compares
 * the press and the release only, not the path between. So a lasso drag that closes its loop where it began also sends
 * a click, at about where the drag began. A click this soon after a lasso drag, near where it began or ended, belongs
 * to the drag and is dropped. (terra-draw's freehand mode adds no point within its closing distance of the first, so
 * the path's last point can be far from the release.)
 */
export const DRAG_CLICK_MS = 300;
/** Half a report mark (24 px, 44 px on a coarse pointer), for spreading the marks (K11). */
const markRadius = (coarse: boolean) => (coarse ? 22 : 12);
/** Half a job pin (the pinned .kit-pin: 36 x 38 px, 44 px on a coarse pointer), for spreading it with the marks (K11). */
const pinRadius = (coarse: boolean) => (coarse ? 22 : 19);
/**
 * Half a job pin's box, for telling when two pins meet (UX review 7): the badge over the digits is a box, not a circle,
 * so two pins whose boxes touch are spread even when their middles are a circle's width apart. Half the widest
 * label ("1046" in 12 px mono with its padding, 35 px) and half the badge with its digits (38 px), plus 2 px.
 */
export const PIN_HALF = (coarse: boolean) => (coarse ? { w: 22, h: 22 } : { w: 20, h: 21 });
/** How far round a pin no count bubble is drawn, past the pin's own box (C13: a count never sits under a pin's digits). */
export const PIN_BUBBLE_PAD_PX = 22;
/** An opportunity bubble's radius: the size of an index bubble of the same count, at least a finger's on a coarse pointer. */
function oppBubbleRadius(coarse: boolean): unknown[] {
  const across = ["round", ["+", 18, ["*", 3, ["log10", ["max", 1, ["coalesce", ["get", "point_count"], 1]]]]]];
  return ["max", coarse ? 22 : 0, ["/", across, 2]];
}
/**
 * The furthest any opportunity mark is drawn from its point, in px (code review 3): the bubble (centred on its point;
 * at most 22 px on a coarse pointer, round(18 + 3·log10 90,313)/2 = 17 px with a mouse) and its 1.5 px stroke, the
 * 13 px badge, the 7 px ring dot. The keep-clear pad (BUBBLE_PAD_PX) must reach at least this far.
 */
export const oppReachPx = (coarse: boolean) => Math.max(coarse ? 22 : 17, 13, 7) + 1.5;

/**
 * The pinned Opportunity Leads badge (rts-opportunity-leads: the rounded square in #2E6BFF with the white binoculars,
 * design/canvas/v1/DESIGN.md) with a white S disc at its lower right for a storm opportunity, drawn in code for
 * map.addImage at twice the pixels. Null where no 2D canvas is at hand (the opportunity dots then show without it).
 */
export function opportunityBadge(doc: Document | undefined): { width: number; height: number; data: Uint8ClampedArray } | null {
  try {
    const c = doc?.createElement("canvas");
    const g = c?.getContext?.("2d");
    if (!c || !g) return null;
    const S = 2;
    const size = 20 * S;
    const W = size + 6 * S;
    c.width = W;
    c.height = W;
    const r = 6.4 * S;
    g.fillStyle = OPPORTUNITY_COLOUR;
    g.strokeStyle = "#FFFFFF";
    g.lineWidth = 1.5 * S;
    g.beginPath();
    g.moveTo(r + 1, 1);
    g.arcTo(size + 1, 1, size + 1, size + 1, r);
    g.arcTo(size + 1, size + 1, 1, size + 1, r);
    g.arcTo(1, size + 1, 1, 1, r);
    g.arcTo(1, 1, size + 1, 1, r);
    g.closePath();
    g.fill();
    g.stroke();
    // The glyph: the pinned 24-unit binoculars, placed as the badge places it (19 to 81 of 100).
    const k = (size * 0.62) / 24;
    const o = 1 + size * 0.19;
    g.save();
    g.translate(o, o);
    g.scale(k, k);
    g.strokeStyle = "#FFFFFF";
    g.lineWidth = 2.5;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.arc(7.5, 15.5, 3.5, 0, Math.PI * 2);
    g.moveTo(20, 15.5);
    g.arc(16.5, 15.5, 3.5, 0, Math.PI * 2);
    g.moveTo(6, 12);
    g.lineTo(8, 5);
    g.moveTo(18, 12);
    g.lineTo(16, 5);
    g.moveTo(10, 13);
    g.lineTo(14, 13);
    g.stroke();
    g.restore();
    // The S disc (UX review 17): blue with a white letter and a white edge, tucked into the lower right corner, so it
    // reads as part of the badge and never as a third report letter in a white circle like H and W.
    const cx = W - 6.5 * S;
    const cy = W - 6.5 * S;
    g.fillStyle = OPPORTUNITY_COLOUR;
    g.beginPath();
    g.arc(cx, cy, 6 * S, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#FFFFFF";
    g.lineWidth = 1.5 * S;
    g.stroke();
    g.fillStyle = "#FFFFFF";
    g.font = `700 ${9 * S}px sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(STORM_LETTER, cx, cy + 0.5 * S);
    const img = g.getImageData(0, 0, W, W);
    return { width: W, height: W, data: img.data };
  } catch {
    return null;
  }
}
/**
 * The furthest a report mark is moved to keep it clear of the phone's controls, in its own radius (MT5's check,
 * 2026-11-29): 2, a mark's width. A mark is a real report at a real point, so one that would have to go further is
 * hidden at its point instead (placeMark), never shown over a place it is not. The phone's screen asks for it through
 * setKeepClear's `moveRadii`.
 */
export const MARK_MOVE_RADII = 2;
/**
 * The furthest a report mark is moved beside the rail and the cluster (the desktop's and a tablet's layout), in its own
 * radius, and the cap when a screen names none (MT5's second check, 2026-11-29; until Carson decides): 5, 60 px with a
 * mouse. Clearing one of those controls never takes more (a mark under the rail at the box's edge moves 58 px), so a
 * mark whose nearest way out of a control is clear moves as K11 always moved it. Only a mark that would be carried
 * further (round both controls: 302 px; along the band from the box's edge: up to 512 px) is hidden at its point.
 */
export const RAIL_MOVE_RADII = 5;
/** The largest count bubble's radius (90,313 points: round(26 + 5·log10 n) / 2), for leaving bubbles out under the controls. */
const BUBBLE_PAD_PX = 26;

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
 * The terra-draw mode a tool runs in for a pointer (MT5, P10): TERRA_DRAW_MODE, except the lasso on a coarse pointer,
 * which stays in the static mode. terra-draw's freehand mode takes every one-finger drag as a lasso (on touch it never
 * lets the map pan), so a finger taps the corners (lassoInput "taps"), which the engine takes from the map's clicks.
 */
export function drawModeFor(tool: Tool, coarse: boolean): string {
  return tool === "lasso" && lassoInput(coarse) === "taps" ? "static" : TERRA_DRAW_MODE[tool];
}

/** A rectangle in the container's pixels, as left, top, right and bottom edges. */
type Edges = { l: number; t: number; r: number; b: number };

/**
 * Where a report mark goes to be clear of the controls laid over the map (K11, with MT5's finding): a mark inside any
 * control's rectangle, padded by the mark's radius and 2 px, takes the nearest of the four exits of every padded
 * rectangle it is in that lies inside the box (a radius from its edges) and outside every padded rectangle, and
 * outside every padded `avoid` rectangle too (the layers a screen names as cover, which a mark is never moved under).
 * So two rectangles that touch (a control just above the credit lines) never bounce a mark from one under the other.
 * Only when no exit is clear does it fall back to moving out of each rectangle in turn, to that rectangle's nearest
 * exit inside the box. A mark under no rectangle stays where it is. At every width (K11, 2026-11-29). Pure: positions
 * in, a position out.
 */
export function markClearOf(at: { x: number; y: number }, rects: readonly ScreenRect[], box: { width: number; height: number }, radius: number, avoid: readonly ScreenRect[] = []): { x: number; y: number } {
  const pad = radius + 2;
  const padOf = (c: ScreenRect): Edges => ({ l: c.left - pad, t: c.top - pad, r: c.right + pad, b: c.bottom + pad });
  const padded: Edges[] = rects.map(padOf);
  const kept: Edges[] = avoid.map(padOf);
  const inside = (x: number, y: number, q: Edges) => x > q.l && x < q.r && y > q.t && y < q.b;
  const inBox = (x: number, y: number) => x >= radius && x <= box.width - radius && y >= radius && y <= box.height - radius;
  const exits = (x: number, y: number, q: Edges): Array<[number, number, number]> => [
    [q.r, y, q.r - x],
    [q.l, y, x - q.l],
    [x, q.b, q.b - y],
    [x, q.t, y - q.t],
  ];
  const holding = padded.filter((q) => inside(at.x, at.y, q));
  if (!holding.length) return { x: at.x, y: at.y };
  const clear = holding
    .flatMap((q) => exits(at.x, at.y, q))
    .filter(([x, y]) => inBox(x, y) && !padded.some((q) => inside(x, y, q)) && !kept.some((q) => inside(x, y, q)))
    .sort((u, v) => u[2] - v[2]);
  if (clear[0]) return { x: clear[0][0], y: clear[0][1] };
  // Nothing is clear (the controls cover every way out): out of each rectangle in turn, as before.
  let x = at.x;
  let y = at.y;
  for (const q of padded) {
    if (!inside(x, y, q)) continue;
    const ways = exits(x, y, q)
      .filter(([ex, ey]) => inBox(ex, ey))
      .sort((u, v) => u[2] - v[2]);
    if (ways[0]) [x, y] = ways[0];
  }
  return { x, y };
}

/**
 * Where a mark's day tag goes (S2, with the UX check of 2026-11-29): under the mark, as drawn, unless the tag would meet
 * a control or cover (the credit lines, the cluster, the phone's stack) or leave the box; then above the mark, when
 * that place is clear. The tag is `w` by `h` px, 5 px from the mark's edge (draft/live-maps.css). Pure.
 */
export function tagSide(at: { x: number; y: number }, radius: number, tag: { w: number; h: number }, rects: readonly ScreenRect[], box: { width: number; height: number }): "below" | "above" {
  const fits = (top: number) => {
    const l = at.x - tag.w / 2, r = at.x + tag.w / 2, b = top + tag.h;
    if (top < 0 || b > box.height) return false;
    return !rects.some((c) => l < c.right && r > c.left && top < c.bottom && b > c.top);
  };
  if (fits(at.y + radius + 5)) return "below";
  return fits(at.y - radius - 5 - tag.h) ? "above" : "below";
}

/** A day tag's size, in px: 10 px bold text in a 4 px padded pill (draft/live-maps.css), measured loosely. */
const tagBox = (t: string) => ({ w: Math.ceil(t.length * 6.2) + 10, h: 16 });

/** Why a report mark is hidden (placeMark): its point is outside the box, under a cover, or too far from clear. */
export type MarkHidden = "off-box" | "covered" | "far";

/**
 * Where a report mark shows (K11 with MT5's checks, 2026-11-29). `point` is its report's point on the screen and
 * `spot` where the spreading of overlapping marks put it. A point outside the box: the spot, hidden (the box clips
 * it). A point under a cover (the phone's stack): the point itself, hidden behind the cover, never moved round it. Else
 * the spot is moved clear of the controls and of the covers alike (markClearOf; a point just beside a cover moves out
 * from under its edge, never into another cover) and kept inside the box; if that would move it more than `maxMove`
 * from the spot, or any part of it would still lie under a cover (its middle within a radius of one), it stays at its
 * point, hidden. With `wholeOnly` (a coarse pointer or the phone, P3), the same goes for a control: a mark that found no
 * clear place and would still lie partly under one (near the box's edge, under the credit lines) is hidden at its point
 * rather than shown where no finger can reach it. So a mark that shows is whole beside a cover, whole beside every
 * control with `wholeOnly`, and never more than `maxMove` from where the spreading put it. Pure.
 */
export function placeMark(
  point: { x: number; y: number },
  spot: { x: number; y: number },
  o: { clear: readonly ScreenRect[]; cover?: readonly ScreenRect[]; box: { width: number; height: number }; radius: number; maxMove?: number; wholeOnly?: boolean },
): { x: number; y: number; hidden: MarkHidden | null } {
  const { box, radius: R } = o;
  const cover = o.cover ?? [];
  if (!(point.x >= 0 && point.x <= box.width && point.y >= 0 && point.y <= box.height)) return { x: spot.x, y: spot.y, hidden: "off-box" };
  const meets = (list: readonly ScreenRect[], x: number, y: number, p: number) => list.some((c) => x > c.left - p && x < c.right + p && y > c.top - p && y < c.bottom + p);
  const under = (x: number, y: number, p = 0) => meets(cover, x, y, p);
  if (under(point.x, point.y)) return { x: point.x, y: point.y, hidden: "covered" };
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const q = markClearOf(spot, [...o.clear, ...cover], box, R, cover);
  const x = clamp(q.x, R, box.width - R);
  const y = clamp(q.y, R, box.height - R);
  if (Math.hypot(x - spot.x, y - spot.y) > (o.maxMove ?? Infinity)) return { x: point.x, y: point.y, hidden: "far" };
  if (under(x, y, R) || (o.wholeOnly && meets(o.clear, x, y, R))) return { x: point.x, y: point.y, hidden: "covered" };
  return { x, y, hidden: null };
}

/**
 * The hatch for outside radar coverage and outside the stored storm area: slate diagonal lines on clear, made in
 * code (no image file), for map.addImage.
 */
export function hatchPattern(size = 8, cross = false): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // One diagonal (outside coverage, outside the stored area), or both (a chosen day unknown at the cell; S2).
      if ((x + y) % size >= 2 && (!cross || (x - y + size) % size >= 2)) continue;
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
  /** A coarse primary pointer: the 44 px bubbles and marks and the 30 px finger (setCoarse changes it). */
  let coarse = Boolean(options.coarse);
  /**
   * Whether the lasso takes tapped corners only (terra-draw static) or a drag too (freehand): the primary pointer's
   * answer at first (lassoInput), then each gesture's own pointer (lassoGesture, the pointerdown listener below).
   */
  let lassoTaps = lassoInput(coarse) === "taps";
  /** The terra-draw mode for a tool now (drawModeFor, with the lasso as its last gesture left it). */
  const modeOf = (t: Tool) => drawModeFor(t, t === "lasso" ? lassoTaps : coarse);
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
  const layers: LayerSwitches = { dots: true, colour: true, reports: true, radar: true, outlook: false, warnings: false, heatmap: false, pins: true, opportunities: true };
  let storm: StormDayOnMap | null = null;
  /** The building points the storm filter keeps (setIndexMask), or null for every point. */
  let indexKeep: PointMask = null;
  let forecast: GeoJsonCollection | null = null;
  let warnings: GeoJsonCollection | null = null;
  let heat: GeoJsonCollection | null = null;
  let sideLengths: GeoJsonCollection | null = null;
  let current: number | null = null;
  let open: number | null = null;
  type Mark = { marker: any; on: boolean; at: Position; id: string; el: HTMLElement; veiled?: boolean; pin?: boolean; off?: [number, number] };
  let reportMarks: Mark[] = [];
  /** The job pins' marks (setPins), laid out with the report marks (K11). */
  let pinMarks: Mark[] = [];
  let pins: readonly JobPinOnMap[] = [];
  /** What the pin buttons were built from (ids, steps, points, digits, approximate): a change rebuilds them. */
  let pinsBuilt = "";
  /** The storm opportunity leads (setOpportunities), or null. */
  let opps: GeoJsonCollection | null = null;
  /** The keep-clear filter last set on the opportunity layers, as JSON. */
  let oppClearShown = "";
  let meMark: any = null;
  let keepClear: ScreenRect[] = [];
  /** The layers a screen names as cover (setKeepClear): marks stay at their points under them, hidden. */
  let keepCover: ScreenRect[] = [];
  /** The furthest a mark is moved clear of them, in its radius (setKeepClear's `moveRadii`). */
  let keepMoveRadii = RAIL_MOVE_RADII;
  /** Marks shown whole beside the controls too, or hidden (setKeepClear's `wholeOnly`). */
  let keepWholeOnly = false;
  let creditsInUse = new Set<CreditSource>();
  let dotColourShown = "";
  /** The keep-clear filter last set on the bubble layers, as JSON ("null": none, as the layers start). */
  let clearShown = "null";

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
    // Pins stand on index buildings, and opportunities are index buildings near the storm data (R4).
    if (options.index && ((layers.pins && pins.length) || (layers.opportunities && opps && opps.features.length))) on.add("buildings");
    if (storm && layers.opportunities && opps && opps.features.length) {
      if (storm.reports.length) on.add("reports");
      if (storm.radarGeo) on.add("radar");
    }
    for (const s of creditsInUse) if (s !== "buildings" || options.index) on.add(s);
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
    if (!map.hasImage?.(LIVE_IDS.crossHatch)) map.addImage(LIVE_IDS.crossHatch, hatchPattern(8, true), { pixelRatio: 1 });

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
    // A cell a chosen day leaves unknown (its features name the days) is cross-hatched, so it never reads as the
    // outside hatch; the stored bands of one day (no days named) keep the plain hatch.
    add({ id: LIVE_IDS.noCoverageFill, type: "fill", source: LIVE_IDS.noCoverage, layout: { visibility: "none" }, paint: { "fill-pattern": ["case", ["has", "days"], LIVE_IDS.crossHatch, LIVE_IDS.hatch], "fill-antialias": false } }, under);
    map.addSource(LIVE_IDS.radar, { type: "geojson", data: NONE });
    LIVE_IDS.radarBands.forEach((id, band) =>
      add({ id, type: "fill", source: LIVE_IDS.radar, filter: ["==", ["get", "band"], band], layout: { visibility: "none" }, paint: { "fill-color": LOOK.slate, "fill-opacity": LOOK.bandOpacity[band], "fill-antialias": false } }, under),
    );
    map.addSource(LIVE_IDS.radarEdge, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.radarEdgeLine, type: "line", source: LIVE_IDS.radarEdge, layout: { visibility: "none" }, paint: { "line-color": LOOK.slateEdge, "line-width": 1.5, "line-dasharray": [4, 2.67] } }, under);
    // S2: a thin solid edge between the areas of different days of origin, so each day label belongs to a shape.
    map.addSource(LIVE_IDS.radarDayEdge, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.radarDayEdgeLine, type: "line", source: LIVE_IDS.radarDayEdge, layout: { visibility: "none" }, paint: { "line-color": LOOK.slateEdge, "line-width": 1, "line-opacity": 0.8 } }, under);
    // S2: with several days on, each band area is labelled with the day its value came from (its dayTag), where there
    // is room; the building card names every chosen day's band at a spot.
    add({ id: LIVE_IDS.radarDays, type: "symbol", source: LIVE_IDS.radar, filter: ["has", "dayTag"], layout: { visibility: "none", "text-field": ["get", "dayTag"], "text-font": fonts.bold, "text-size": 11, "text-padding": 4, "text-max-width": 10 }, paint: { "text-color": LOOK.ink, "text-halo-color": LOOK.white, "text-halo-width": 1.5 } }, under);
    // And each cross-hatched area names the day or days unknown there.
    add({ id: LIVE_IDS.noCoverageDays, type: "symbol", source: LIVE_IDS.noCoverage, filter: ["has", "dayTag"], layout: { visibility: "none", "text-field": ["get", "dayTag"], "text-font": fonts.bold, "text-size": 11, "text-padding": 4, "text-max-width": 10 }, paint: { "text-color": LOOK.ink, "text-halo-color": LOOK.white, "text-halo-width": 1.5 } }, under);
    map.addSource(LIVE_IDS.heat, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.heatLayer, type: "heatmap", source: LIVE_IDS.heat, layout: { visibility: "none" }, paint: heatmapPaint() }, under);

    // The building index, over everything in the style: bubbles to z13, dots from z14 (the footprints are the style's).
    dotColourShown = layers.colour ? LOOK.notVisited : LOOK.dot;
    // An outlook label may move round its point to find room (variable anchors), so it gives way to the counts without
    // being lost wherever bubbles are dense.
    const outlookLabel = { id: LIVE_IDS.outlookLabel, type: "symbol", source: LIVE_IDS.outlook, layout: { visibility: "none", "text-field": ["get", "label"], "text-font": fonts.regular, "text-size": 11, "text-max-width": 18, "text-variable-anchor": ["center", "top", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"], "text-radial-offset": 2, "text-padding": 1 }, paint: { "text-color": "#3B4A5A", "text-halo-color": LOOK.white, "text-halo-width": 1.5 } };
    if (options.index) {
      map.addSource(LIVE_IDS.index, { type: "geojson", data: buildingFeatures(options.index, indexKeep), cluster: true, clusterMaxZoom: 13, clusterRadius: 50 });
      // .kit-bub's shadow (0 1px 3px, ink at .15): a blurred ring a little larger than the bubble, 1 px down.
      add({ id: LIVE_IDS.bubbleShadow, type: "circle", source: LIVE_IDS.index, maxzoom: 14, paint: { "circle-color": LOOK.ink, "circle-opacity": 0.15, "circle-radius": ["+", bubbleRadius(coarse), 1.5], "circle-blur": 0.2, "circle-translate": [0, 1] } });
      add({
        id: LIVE_IDS.bubbles,
        type: "circle",
        source: LIVE_IDS.index,
        maxzoom: 14,
        paint: { ...clusterCirclePaint(LOOK.bubbleFill, LOOK.bubbleEdge), "circle-radius": bubbleRadius(coarse), "circle-stroke-width": 1.5, "circle-opacity": 1 },
      });
      add({ id: LIVE_IDS.dots, type: "circle", source: LIVE_IDS.index, minzoom: 14, filter: ["!", ["has", "point_count"]], paint: { "circle-color": dotColourShown, "circle-radius": dotRadius(), "circle-stroke-color": LOOK.white, "circle-stroke-width": 1 } });
      const ring = (id: string, offset: number, colour: string, width: number, which: number | null) =>
        add({ id, type: "circle", source: LIVE_IDS.index, minzoom: 14, filter: ["==", ["id"], which ?? -1], paint: { "circle-radius": dotRadius(offset), "circle-opacity": 0, "circle-stroke-color": colour, "circle-stroke-width": width } });
      // K10: the picked building 2 px white then 2 px ink; the open one 3 px white then 2.5 px blue.
      ring(LIVE_IDS.openHalo, 0, LOOK.white, 3, open);
      ring(LIVE_IDS.open, 3, LOOK.blue, 2.5, open);
      ring(LIVE_IDS.curHalo, 0, LOOK.white, 2, current);
      ring(LIVE_IDS.cur, 2, LOOK.ink, 2, current);
      // The outlook's labels sit over the dots, so they are read first, and under the counts. Symbols higher up are
      // placed first, and the counts take part in placement (text-ignore-placement off, with a little padding), so a
      // long outlook label gives way to a count instead of printing over it. The counts still always show.
      add(outlookLabel);
      add({
        id: LIVE_IDS.counts,
        type: "symbol",
        source: LIVE_IDS.index,
        maxzoom: 14,
        layout: { "text-field": ["number-format", ["coalesce", ["get", "point_count"], 1], { locale: "en-US" }], "text-font": fonts.bold, "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": false, "text-padding": 4 },
        paint: { "text-color": LOOK.ink },
      });
    } else add(outlookLabel);

    // Storm opportunity leads (part G, 2026-11-29), over the index: blue count bubbles to z13, centred on their cluster
    // (the gray index bubbles step aside while they show: UX review 6), blue ring dots with a white middle to z15 (never
    // a filled dot, which is an Interested door: UX review 1), and the pinned binoculars badge with its S from z16.
    map.addSource(LIVE_IDS.opp, { type: "geojson", data: opps ?? NONE, cluster: true, clusterMaxZoom: 13, clusterRadius: 50 });
    add({
      id: LIVE_IDS.oppBubbles,
      type: "circle",
      source: LIVE_IDS.opp,
      maxzoom: 14,
      filter: ["has", "point_count"],
      layout: { visibility: "none" },
      paint: { "circle-color": OPPORTUNITY_COLOUR, "circle-radius": oppBubbleRadius(coarse), "circle-stroke-color": LOOK.white, "circle-stroke-width": 1.5 },
    });
    add({
      id: LIVE_IDS.oppCounts,
      type: "symbol",
      source: LIVE_IDS.opp,
      maxzoom: 14,
      filter: ["has", "point_count"],
      layout: { visibility: "none", "text-field": ["number-format", ["get", "point_count"], { locale: "en-US" }], "text-font": fonts.bold, "text-size": 11, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": LOOK.white },
    });
    // A lone point below z14 (no cluster) shows as a dot too.
    add({ id: LIVE_IDS.oppDots, type: "circle", source: LIVE_IDS.opp, maxzoom: 16, filter: ["!", ["has", "point_count"]], layout: { visibility: "none" }, paint: { "circle-color": LOOK.white, "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3.5, 14, 4, 16, 5], "circle-stroke-color": OPPORTUNITY_COLOUR, "circle-stroke-width": 2.5 } });
    const badge = opportunityBadge(doc);
    if (badge && !map.hasImage?.(LIVE_IDS.oppBadge)) map.addImage(LIVE_IDS.oppBadge, badge, { pixelRatio: 2 });
    add({
      id: LIVE_IDS.oppBadges,
      type: badge ? "symbol" : "circle",
      source: LIVE_IDS.opp,
      minzoom: 16,
      filter: ["!", ["has", "point_count"]],
      layout: badge ? { visibility: "none", "icon-image": LIVE_IDS.oppBadge, "icon-allow-overlap": true, "icon-ignore-placement": true } : { visibility: "none" },
      ...(badge ? {} : { paint: { "circle-color": OPPORTUNITY_COLOUR, "circle-radius": 8, "circle-stroke-color": LOOK.white, "circle-stroke-width": 2 } }),
    });
    // The open building's opportunity mark, ringed in ink over the badge (UX review 12): the building it means.
    add({ id: LIVE_IDS.oppSel, type: "circle", source: LIVE_IDS.opp, minzoom: 14, filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], open ?? -1]], layout: { visibility: "none" }, paint: { "circle-opacity": 0, "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 9, 16, 17], "circle-stroke-color": LOOK.ink, "circle-stroke-width": 2.5 } });

    // A tapped lasso, which the engine draws itself (terra-draw's freehand mode takes drags only), in the freehand look.
    map.addSource(LIVE_IDS.lasso, { type: "geojson", data: NONE });
    add({ id: LIVE_IDS.lassoFill, type: "fill", source: LIVE_IDS.lasso, filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": LOOK.blue, "fill-opacity": 0.1 } });
    add({ id: LIVE_IDS.lassoLine, type: "line", source: LIVE_IDS.lasso, filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": LOOK.blue, "line-width": 2 } });
    add({ id: LIVE_IDS.lassoCorners, type: "circle", source: LIVE_IDS.lasso, filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": LOOK.white, "circle-radius": 3, "circle-stroke-color": LOOK.ink, "circle-stroke-width": 1.5 } });

    // The side lengths sit over everything, so they are read first.
    map.addSource(EDGE_LENGTH_SOURCE_ID, { type: "geojson", data: sideLengths ?? NONE });
    add(edgeLengthLayer(fonts.bold));
  };

  // ---- Clear of the controls laid over the map (K11) ----

  /**
   * The job pins' boxes on the screen where they show (not hidden), padded so no count bubble's middle sits under a
   * pin's digits (code review 13, UX review 7): a count bubble steps aside for a pin as it does for a control.
   */
  const pinBoxes = (): ScreenRect[] => {
    if (!map?.project) return [];
    const { w, h } = PIN_HALF(coarse);
    const out: ScreenRect[] = [];
    for (const m of pinMarks) {
      if (!m.on || m.veiled) continue;
      const p = map.project(m.at);
      const x = (p.x as number) + (m.off?.[0] ?? 0);
      const y = (p.y as number) + (m.off?.[1] ?? 0);
      out.push({ left: x - w - PIN_BUBBLE_PAD_PX, top: y - h - PIN_BUBBLE_PAD_PX, right: x + w + PIN_BUBBLE_PAD_PX, bottom: y + h + PIN_BUBBLE_PAD_PX });
    }
    return out;
  };
  /**
   * A filter that leaves out the index features under the controls, padded by the largest bubble (and so by the
   * furthest any opportunity mark is drawn from its point: oppReachPx), and under the job pins; null with none.
   */
  const clearFilter = (): unknown[] | null => {
    const pinsAt = pinBoxes();
    if ((!keepClear.length && !keepCover.length && !pinsAt.length) || !map?.unproject) return null;
    const polys: Position[][][] = [];
    const rects = [...keepClear, ...keepCover].map((r) => ({ left: r.left - BUBBLE_PAD_PX, top: r.top - BUBBLE_PAD_PX, right: r.right + BUBBLE_PAD_PX, bottom: r.bottom + BUBBLE_PAD_PX }));
    for (const r of [...rects, ...pinsAt]) {
      const a = map.unproject([r.left, r.top]);
      const b = map.unproject([r.right, r.bottom]);
      if (!a || !b) continue;
      const w = Math.min(a.lng, b.lng), e = Math.max(a.lng, b.lng), s = Math.min(a.lat, b.lat), n = Math.max(a.lat, b.lat);
      polys.push([[[w, s], [e, s], [e, n], [w, n], [w, s]]]);
    }
    return polys.length ? ["!", ["within", { type: "MultiPolygon", coordinates: polys }]] : null;
  };
  /** The open building's ring (setOpen): its own filter, before the keep-clear filter is added. */
  const oppSelFilter = (): unknown[] => ["all", ["!", ["has", "point_count"]], ["==", ["get", "b"], open ?? -1]];
  /**
   * The opportunity layers' own filters, before the keep-clear filter is added; the open building's ring among them
   * (adversarial check L4, 2026-11-29: it was drawn under the rail when the map was panned with a card open).
   */
  const oppFilters = (): ReadonlyArray<[string, unknown[]]> => [
    [LIVE_IDS.oppBubbles, ["has", "point_count"]],
    [LIVE_IDS.oppCounts, ["has", "point_count"]],
    [LIVE_IDS.oppDots, ["!", ["has", "point_count"]]],
    [LIVE_IDS.oppBadges, ["!", ["has", "point_count"]]],
    [LIVE_IDS.oppSel, oppSelFilter()],
  ];
  /** Opportunity leads are never drawn under the controls laid over the map (K11), nor under a pin, at any zoom. */
  const applyOppClear = () => {
    if (!loaded || destroyed || !map) return;
    const f = clearFilter();
    const key = JSON.stringify([f, open ?? -1]);
    if (key === oppClearShown) return;
    oppClearShown = key;
    for (const [id, base] of oppFilters()) if (has(id)) map.setFilter(id, f ? ["all", base, f] : base);
  };
  /** Count bubbles are never drawn under the controls laid over the map (T1, K11). Bubbles show below z14 only. */
  const applyKeepClear = () => {
    applyOppClear();
    if (!loaded || destroyed || !options.index || !map) return;
    if ((map.getZoom?.() ?? 0) >= 14 && clearShown) return;
    const f = clearFilter();
    const key = JSON.stringify(f);
    if (key === clearShown) return;
    clearShown = key;
    for (const id of [LIVE_IDS.bubbleShadow, LIVE_IDS.bubbles, LIVE_IDS.counts]) if (has(id)) map.setFilter(id, f);
  };

  /**
   * K11 for the report marks: marks closer than a mark's width are fanned out round their middle (in id order), every
   * mark is kept inside the box and clear of the controls (placeMark), and a mark whose point is outside the box is out
   * of the tab order and hidden from screen readers (the box clips it). A mark whose point is under a cover, that
   * would show part under one (or under a control, with keepWholeOnly), or that would move more than the screen's cap
   * (keepMoveRadii of its radius), stays at its point and is hidden: out of the tab order, hidden from screen readers
   * and not drawn. The marks' points never move: only their screen offset.
   */
  const layoutMarks = () => {
    if (!map || !loaded || destroyed) return;
    const W = options.container.clientWidth;
    const H = options.container.clientHeight;
    const shown = [...reportMarks, ...pinMarks].filter((m) => m.on);
    if (!shown.length || !W || !H || !map.project) return;
    // Pins are marks (K11): spread with the report marks, each by its own size.
    const radius = (m: Mark) => (m.pin ? pinRadius(coarse) : markRadius(coarse));
    const pts = shown.map((m) => {
      const p = map.project(m.at);
      return { m, R: radius(m), x: p.x as number, y: p.y as number, tx: p.x as number, ty: p.y as number };
    });
    const parent = pts.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
    // Two marks meet within their radii; a pin is a box (its badge over its digits: PIN_HALF), so a pin meets another
    // mark when their boxes overlap (UX review 7: "1027" and "1031" ran together at 1280 px).
    const half = (m: Mark, R: number) => (m.pin ? PIN_HALF(coarse) : { w: R, h: R });
    const meet = (a: (typeof pts)[number], b: (typeof pts)[number]) => {
      if (!a.m.pin && !b.m.pin) return Math.hypot(a.x - b.x, a.y - b.y) < a.R + b.R;
      const ha = half(a.m, a.R), hb = half(b.m, b.R);
      return Math.abs(a.x - b.x) < ha.w + hb.w && Math.abs(a.y - b.y) < ha.h + hb.h;
    };
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (meet(pts[i]!, pts[j]!)) parent[root(i)] = root(j);
    const groups = new Map<number, typeof pts>();
    pts.forEach((p, i) => {
      const k = root(i);
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
    });
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      g.sort((a, b) => (a.m.id < b.m.id ? -1 : a.m.id > b.m.id ? 1 : 0));
      const cx = g.reduce((t, p) => t + p.x, 0) / g.length;
      const cy = g.reduce((t, p) => t + p.y, 0) / g.length;
      const r = (Math.max(...g.map((p) => p.R)) + 2) / Math.sin(Math.PI / g.length);
      g.forEach((p, i) => {
        const a = Math.PI + (2 * Math.PI * i) / g.length;
        p.tx = cx + r * Math.cos(a);
        p.ty = cy + r * Math.sin(a);
      });
    }
    for (const p of pts) {
      const R = p.R;
      const q = placeMark({ x: p.x, y: p.y }, { x: p.tx, y: p.ty }, { clear: keepClear, cover: keepCover, box: { width: W, height: H }, radius: R, maxMove: keepMoveRadii * R, wholeOnly: keepWholeOnly });
      p.m.off = [Math.round(q.x - p.x), Math.round(q.y - p.y)];
      p.m.marker.setOffset?.(p.m.off);
      // A day tag that would hang under a control or off the box sits above its mark instead.
      const tag = p.m.el.dataset?.day;
      if (tag) {
        const side = q.hidden ? "below" : tagSide({ x: q.x, y: q.y }, R, tagBox(tag), [...keepClear, ...keepCover], { width: W, height: H });
        if (side === "above") p.m.el.dataset.tag = "above";
        else delete p.m.el.dataset.tag;
      }
      if (!q.hidden) {
        p.m.el.removeAttribute?.("tabindex");
        p.m.el.removeAttribute?.("aria-hidden");
      } else {
        p.m.el.setAttribute("tabindex", "-1");
        p.m.el.setAttribute("aria-hidden", "true");
      }
      // Under a cover or too far from clear: not drawn either, so no part of it shows beside the cover. A mark off the
      // box is left to the box's clip, as before.
      const veiled = q.hidden === "covered" || q.hidden === "far";
      if (veiled !== Boolean(p.m.veiled)) {
        p.m.veiled = veiled;
        if (p.m.el.style) p.m.el.style.visibility = veiled ? "hidden" : "";
      }
    }
  };

  const applyStormData = () => {
    if (!loaded) return;
    setData(LIVE_IDS.radar, storm?.radarGeo?.bands);
    setData(LIVE_IDS.radarEdge, storm?.radarGeo?.edge);
    setData(LIVE_IDS.radarDayEdge, (storm?.radarGeo as { dayEdge?: unknown } | null | undefined)?.dayEdge);
    setData(LIVE_IDS.noCoverage, storm?.radarGeo?.noCoverage);
  };

  const applyLayers = () => {
    if (!loaded || destroyed) return;
    const dots = layers.dots && Boolean(options.index);
    // One number per place (UX review 6): while storm opportunity leads show, their blue count bubbles stand alone and
    // the gray building count bubbles step aside (below z14); the building dots from z14 stay.
    const oppOn = Boolean(layers.opportunities && opps && opps.features.length);
    for (const id of [LIVE_IDS.bubbleShadow, LIVE_IDS.bubbles, LIVE_IDS.counts]) show(id, dots && !oppOn);
    for (const id of [LIVE_IDS.dots, LIVE_IDS.curHalo, LIVE_IDS.cur, LIVE_IDS.openHalo, LIVE_IDS.open]) show(id, dots);
    const dotColour = layers.colour ? LOOK.notVisited : LOOK.dot;
    if (has(LIVE_IDS.dots) && dotColour !== dotColourShown) {
      map.setPaintProperty?.(LIVE_IDS.dots, "circle-color", dotColour);
      dotColourShown = dotColour;
    }
    const radar = Boolean(storm && layers.radar && storm.radarGeo);
    for (const id of [...LIVE_IDS.radarBands, LIVE_IDS.radarEdgeLine, LIVE_IDS.radarDayEdgeLine, LIVE_IDS.noCoverageFill, LIVE_IDS.radarDays, LIVE_IDS.noCoverageDays]) show(id, radar);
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
    for (const m of pinMarks) {
      if (layers.pins && !m.on) m.marker.addTo(map);
      if (!layers.pins && m.on) m.marker.remove();
      m.on = layers.pins;
    }
    for (const id of [LIVE_IDS.oppBubbles, LIVE_IDS.oppCounts, LIVE_IDS.oppDots, LIVE_IDS.oppBadges, LIVE_IDS.oppSel]) show(id, oppOn);
    layoutMarks();
    applyKeepClear();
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
    const tags = storm.tags;
    for (const r of storm.reports) {
      const tag = tags && r.day ? tags[r.day] : undefined;
      const label = reportAria(r, { stormDay: Boolean(tag), zone: storm.timeZone });
      const el = markButton(`kit-mark sv-f pg-rep${windMarked(r) ? " is-w58" : ""}`, reportLetter(r), label, (b) => options.onReport?.(r.id, b), "dialog");
      if (!el) continue;
      el.dataset.report = r.id;
      if (tag) {
        el.dataset.day = tag;
        el.setAttribute("title", label.replace(/\. Open the report$/, ""));
      }
      reportMarks.push({ marker: new M.Marker({ element: el, anchor: "center" }).setLngLat([r.lon, r.lat]), on: false, at: [r.lon, r.lat], id: r.id, el });
    }
  };

  /**
   * While a drawing tool is on, a tap on a pin is the drawing's (a corner, a pin's place), never the pin's: the pins let
   * the press through to the map. With Select, a press opens the pin.
   */
  const pinPress = (el: HTMLElement) => {
    if (el.style) el.style.pointerEvents = tool === "select" ? "" : "none";
  };
  const pinClass = (p: JobPinOnMap) => `rt-jpin sv-f${p.approximate ? " is-approx" : ""}${p.selected ? " is-sel" : ""}`;
  /**
   * The job pins as DOM buttons in the pinned pin look: the step badge (rts-<step>) over the P-number digits, an
   * approximate spot with its "≈" tag. Built again only when a pin's id, step, point, digits or approximate flag
   * changes; a new selection or name updates the buttons in place, so a pressed or focused pin keeps its focus (code
   * review 8). Enter and Space on a pin are the pin's own: they never reach the map's keys.
   */
  const buildPinMarks = () => {
    if (!map || !doc) return;
    const key = JSON.stringify(pins.map((p) => [p.id, p.step, p.at[0], p.at[1], p.digits, p.approximate]));
    if (key === pinsBuilt && pinMarks.length === pins.length) {
      pins.forEach((p, i) => {
        const el = pinMarks[i]!.el;
        // Toggled, never set whole: MapLibre's own marker classes (its absolute position) are on the same element.
        el.classList?.toggle("is-sel", Boolean(p.selected));
        if (el.getAttribute?.("aria-label") !== p.label) el.setAttribute("aria-label", p.label);
        if (p.title) el.setAttribute("title", p.title);
      });
      return;
    }
    for (const m of pinMarks) if (m.on) m.marker.remove();
    pinMarks = [];
    pinsBuilt = key;
    for (const p of pins) {
      const el = markButton(pinClass(p), "", p.label, (b) => options.onPin?.(p.id, b), "dialog");
      if (!el) continue;
      // The badge is the page's own symbol (rts-<step>, a fixed id), and the digits are digits only.
      el.innerHTML = `<svg aria-hidden="true" focusable="false"><use href="#${stepBadge(p.step)}"></use></svg><i>${/^\d{1,6}$/.test(p.digits) ? p.digits : ""}</i>${p.approximate ? '<b aria-hidden="true">≈</b>' : ""}`;
      el.dataset.pin = p.id;
      el.dataset.step = p.step ?? "none";
      if (p.title) el.setAttribute("title", p.title);
      // A button's own keys: Enter and Space press it (its click), and never reach the map's keyboard handler.
      el.addEventListener("keydown", (ev: Event) => {
        const k = (ev as KeyboardEvent).key;
        if (k === "Enter" || k === " ") ev.stopPropagation();
      });
      pinPress(el);
      pinMarks.push({ marker: new M.Marker({ element: el, anchor: "center" }).setLngLat([p.at[0], p.at[1]]), on: false, at: [p.at[0], p.at[1]], id: p.id, el, pin: true });
    }
  };

  // ---- The view ----

  // The view's box: the padded part of the map where a page pads it (the filled Maps page floats its list, rail and
  // header bars over the map's edges, UX review 1, 2026-11-30), so what lies under them is not "in the map area";
  // MapLibre's own bounds (the whole canvas) where there is no padding, as before.
  const bounds = (): Box | null => {
    const p = map?.getPadding?.(), cv = map?.getCanvas?.() as { clientWidth?: number; clientHeight?: number } | undefined;
    const w = cv?.clientWidth ?? 0, h = cv?.clientHeight ?? 0;
    if (map && p && (p.top || p.right || p.bottom || p.left) && w - p.left - p.right > 0 && h - p.top - p.bottom > 0) {
      const a = map.unproject([p.left, p.top]), z = map.unproject([w - p.right, h - p.bottom]);
      return { west: Math.min(a.lng, z.lng), south: Math.min(a.lat, z.lat), east: Math.max(a.lng, z.lng), north: Math.max(a.lat, z.lat) };
    }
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
      pointsInView: layers.dots && options.index ? countInBox(options.index, b, indexKeep) : 0,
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
  /** True while the engine holds double-tap zoom off for a finger's lasso (setTool). */
  let dblTapOff = false;
  /**
   * True while the engine holds a line or a ring itself: a finished shape that Undo corner reopened. terra-draw cannot
   * go on drawing a shape it has finished, so it waits in its static mode, and the map's taps add the corners as they
   * do the lasso's, until the shape is dropped or the tool changes (hold).
   */
  let held = false;
  /** The last lasso drag the engine took: when it ended, and where it began and ended (DRAG_CLICK_MS). */
  let dragEnd: { at: number; start: Position; end: Position } | null = null;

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
  const strayPx = () => CLOSE_PX + (coarse ? 30 : 22);
  const isStray = (p: Position) => Boolean(lastFinish && now() - lastFinish.at < STRAY_MS && lastFinish.vertices.some((v) => pxApart(v, p) <= strayPx()));

  /**
   * Draws the shape the engine holds itself: the lasso (tapped, or a dragged one after Undo corner; terra-draw draws a
   * dragged one), or a line or ring Undo corner reopened (held).
   */
  const renderLasso = () => {
    if (!loaded || destroyed) return;
    setData(LIVE_IDS.lasso, (tool === "lasso" || held) && shapeId === null && sent.length ? drawingFeatures({ tool, points: sent, done: sentDone, problem: null }) : NONE);
  };
  /**
   * The engine holds the shape (on) or gives it back to terra-draw (off). While it holds one, double-tap zoom is off, so
   * a double-tap on the last corner closes the shape and never zooms; off, it is turned back on before terra-draw's own
   * mode starts again (which then sets it as it does), unless a finger's lasso keeps it off (dblTapOff).
   */
  const hold = (on: boolean) => {
    if (held === on) return;
    held = on;
    if (on) map?.doubleClickZoom?.disable?.();
    else if (!dblTapOff) map?.doubleClickZoom?.enable?.();
  };
  const resetSync = () => {
    shapeId = null;
    sent = [];
    sentDone = false;
    lastFinish = null;
    dragEnd = null;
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
    draw.setMode(modeOf(tool));
  };

  // ---- The lasso's tapped corners (T17: "or tap corners and double-tap") ----

  const finishLasso = () => {
    sentDone = true;
    lastFinish = { at: now(), vertices: sent.slice() };
    renderLasso();
    emit({ type: "finish" });
  };

  /**
   * A tap on the map with the lasso, or with a shape the engine holds (held). terra-draw's freehand mode ignores taps,
   * so the engine takes them as corners the way terra-draw's polygon and line modes do. Once a ring has three corners
   * (a line two), a tap within CLOSE_PX of the last corner (the second tap of a double-tap), or of a ring's first,
   * closes it; before that, a tap that close to the last corner adds nothing, so a double-tap never leaves a doubled
   * corner. Any other tap adds a corner. A tap after a finished shape starts a new one, unless it is a double-click's
   * stray.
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
    const ring = TOOL_SHAPE[tool] === "ring";
    if (n && pxApart(sent[n - 1]!, at) <= CLOSE_PX) {
      if (n >= (ring ? 3 : 2)) finishLasso();
      return;
    }
    if (ring && n >= 3 && pxApart(sent[0]!, at) <= CLOSE_PX) {
      finishLasso();
      return;
    }
    sent = [...sent, [at[0], at[1]]];
    renderLasso();
    emit({ type: "tap", at });
  };

  const onChange = (ids: Array<string | number>, type: string) => {
    if (busy || !draw || destroyed || type === "styling") return;
    const mode = modeOf(tool);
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
    const mode = modeOf(tool);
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
      // A drag released near where it began also sends the map a click (DRAG_CLICK_MS): it belongs to this drag.
      dragEnd = { at: now(), start: path[0]!, end: path[path.length - 1]! };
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
    const mode = modeOf(tool);
    if (mode === "static") {
      if (draw)
        quiet(() => {
          draw.setMode("static");
          draw.clear();
        });
      // The lasso loads terra-draw even while it takes a finger's taps, so a mouse's or a pen's drag draws at once.
      if (tool !== "lasso") return;
    }
    const want = tool;
    ensureDraw()
      .then((d) => {
        if (destroyed || tool !== want) return;
        quiet(() => {
          d.setMode("static");
          d.clear();
          d.setMode(modeOf(tool));
        });
      })
      .catch((error) => {
        drawLoading = null;
        if (!destroyed) options.onDrawFail?.(error);
      });
  };

  const drawingNow = () => Boolean(draw && shapeId !== null && draw.getModeState?.() === "drawing");

  /**
   * The lasso's input for the gesture starting now (MT5's check, 2026-11-29; lassoGesture): taps for a finger, so
   * terra-draw waits in its static mode and the map pans; a drag or taps for a mouse or a pen (freehand). terra-draw's
   * freehand mode turns double-click zoom off as it starts and back on as it stops, so a finger's taps turn it off again.
   */
  const setLassoTaps = (taps: boolean) => {
    if (taps === lassoTaps) return;
    lassoTaps = taps;
    if (tool !== "lasso") return;
    if (draw) quiet(() => draw.setMode(modeOf("lasso")));
    if (taps && map?.doubleClickZoom) {
      dblTapOff = true;
      map.doubleClickZoom.disable?.();
    }
  };
  /** Before MapLibre and terra-draw see a press (the capture phase on the container): its pointer sets the lasso's input. */
  const onPress = (e: { pointerType?: string }) => {
    if (tool !== "lasso" || !loaded || destroyed || failed || !e?.pointerType) return;
    const input = lassoGesture(e.pointerType);
    setLassoTaps(input === "taps");
    options.onLassoInput?.(input);
  };

  // ---- Map events ----

  if (map) {
    const canvas = map.getCanvas?.();
    canvas?.setAttribute?.("tabindex", "-1");
    canvas?.setAttribute?.("aria-hidden", "true");
    // MapLibre makes the canvas a region named "Map": the map box (K8) is the one thing announced, so neither stays.
    canvas?.removeAttribute?.("role");
    canvas?.removeAttribute?.("aria-label");
    map.touchZoomRotate?.disableRotation?.();
    options.container.addEventListener?.("pointerdown", onPress as EventListener, true);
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
      buildPinMarks();
      applyLayers();
      applyKeepClear();
      if (tool !== "select") applyTool();
      renderLasso();
      options.onReady?.();
      emitView();
    });
    map.on("moveend", () => {
      applyKeepClear();
      emitView();
    });
    map.on("move", layoutMarks);
    map.on("click", (e: any) => {
      if (!e?.lngLat || destroyed || failed) return;
      const at: Position = [e.lngLat.lng, e.lngLat.lat];
      // A shape Undo corner reopened: the engine takes its corners (terra-draw waits in static mode).
      if (held) {
        if (loaded) lassoTap(at);
        return;
      }
      if (tool === "lasso") {
        // MapLibre compares only where a press began and ended, so a lasso drag that closes its loop where it began
        // arrives here too, just after the drag's finish: that click is the drag's, not a new corner (DRAG_CLICK_MS).
        if (dragEnd && now() - dragEnd.at < DRAG_CLICK_MS && (pxApart(dragEnd.start, at) <= CLOSE_PX || pxApart(dragEnd.end, at) <= CLOSE_PX)) {
          dragEnd = null;
          return;
        }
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
      observer = new ResizeObserver(() => {
        map?.resize?.();
        layoutMarks();
      });
      observer.observe(options.container);
    }
  }

  // ---- Methods ----

  function pickAt(px: { x: number; y: number }, radius = coarse ? 30 : 22): PickHit | null {
    if (!loaded || !map) return null;
    const oppIds = layers.opportunities && opps ? [LIVE_IDS.oppDots, LIVE_IDS.oppBadges, LIVE_IDS.oppBubbles].filter(has) : [];
    const ids = [LIVE_IDS.dots, LIVE_IDS.bubbles, ...oppIds].filter(has);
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
    // An opportunity lead is its building (its feature's b).
    if ((layer === LIVE_IDS.oppDots || layer === LIVE_IDS.oppBadges) && !best.f.properties?.point_count && Number.isInteger(Number(best.f.properties?.b))) return { kind: "building", id: Number(best.f.properties.b), at };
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
    fitTo(box, opts = {}) {
      const pad = opts.padding ?? { top: 40, right: 40, bottom: 40, left: 40 };
      if (!(box[0] <= box[2] && box[1] <= box[3])) return;
      map?.fitBounds?.([[box[0], box[1]], [box[2], box[3]]], { padding: pad, maxZoom: opts.maxZoom ?? 16, duration: 300 });
    },
    home() {
      if (options.home) map?.easeTo?.({ center: options.home.center, zoom: options.home.zoom, duration: 300 });
      else if (options.bounds) map?.fitBounds?.(asArray(options.bounds), { duration: 300 });
    },
    panBy(dx, dy, durationMs = 200) {
      map?.panBy?.([dx, dy], { duration: durationMs });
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
    setIndexMask(keep) {
      indexKeep = keep ?? null;
      if (loaded && options.index) setData(LIVE_IDS.index, buildingFeatures(options.index, indexKeep));
      emitView();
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
    setPins(next) {
      pins = next ? [...next] : [];
      if (loaded) buildPinMarks();
      applyLayers();
    },
    setOpportunities(collection) {
      opps = collection && collection.features.length ? collection : null;
      if (loaded) setData(LIVE_IDS.opp, opps);
      applyLayers();
      applyOppClear();
    },
    setTool(next) {
      if (next === tool) return;
      tool = next;
      for (const m of pinMarks) pinPress(m.el);
      hold(false);
      resetSync();
      // The lasso's Shift+drag would start a box zoom (the spike); every other tool keeps it.
      if (next === "lasso") map?.boxZoom?.disable?.();
      else map?.boxZoom?.enable?.();
      // A finger's lasso (MT5): a double-tap closes it on its last corner, so it never zooms the map while the lasso
      // takes taps. Turned back on before another tool starts, whose terra-draw mode then sets it as it does.
      if (dblTapOff && next !== "lasso") {
        dblTapOff = false;
        map?.doubleClickZoom?.enable?.();
      }
      applyTool();
      // After applyTool: terra-draw turns double-click zoom back on as it leaves a drawing mode for static.
      if (next === "lasso" && modeOf(next) === "static" && map?.doubleClickZoom) {
        dblTapOff = true;
        map.doubleClickZoom.disable?.();
      }
    },
    drawUndo() {
      if (tool === "lasso" || held) {
        // The engine holds the lasso's corners (tapped, or those a drag was thinned to, as the reducer thins it), or a
        // reopened shape's: the last one goes, and a dragged lasso becomes the engine's own drawing, one corner shorter
        // and open again.
        if (sent.length) {
          if (shapeId !== null) dropShapes();
          sent = sent.slice(0, -1);
          sentDone = false;
          lastFinish = null;
          dragEnd = null;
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
          // A finished shape reopened. terra-draw cannot go on drawing a shape it has finished (a tap would start a new
          // one, and every corner placed would be lost), so its feature goes, terra-draw waits in static mode, and the
          // engine holds the corners left and takes the next taps itself, as it does the lasso's (held).
          const id = shapeId;
          quiet(() => {
            draw.removeFeatures([id]);
            draw.setMode("static");
          });
          shapeId = null;
          sent = sent.slice(0, -1);
          sentDone = false;
          lastFinish = null;
          hold(true);
          renderLasso();
        }
      }
      emit({ type: "undo" });
    },
    drawFinish() {
      if (tool === "lasso" || held) {
        if (!sentDone) finishLasso();
        else emit({ type: "finish" });
        return;
      }
      const shape = TOOL_SHAPE[tool];
      if (draw && drawingNow() && (shape === "line" || shape === "ring")) {
        const f = draw.getSnapshotFeature(shapeId);
        const points = f ? committedPositions(f) : sent;
        if (points.length >= (shape === "line" ? 2 : 3)) {
          const mode = modeOf(tool);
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
      // A held shape goes back to terra-draw first, so its own mode sets double-tap zoom as it starts again.
      hold(false);
      if (draw && modeOf(tool) !== "static")
        quiet(() => {
          draw.setMode("static");
          draw.clear();
          draw.setMode(modeOf(tool));
        });
      resetSync();
      emit({ type: "escape" });
    },
    clearDrawing() {
      const was = held;
      hold(false);
      if (draw)
        quiet(() => {
          draw.clear();
          if (was) resetMode();
        });
      resetSync();
    },
    setSideLengths(collection) {
      sideLengths = collection;
      if (loaded) setData(EDGE_LENGTH_SOURCE_ID, collection);
    },
    setKeepClear(rects, opts = {}) {
      const clean = (list: readonly ScreenRect[]) => list.filter((r) => r.right > r.left && r.bottom > r.top).map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
      keepClear = clean(rects);
      keepCover = clean(opts.cover ?? []);
      keepMoveRadii = typeof opts.moveRadii === "number" && opts.moveRadii >= 0 ? opts.moveRadii : RAIL_MOVE_RADII;
      keepWholeOnly = Boolean(opts.wholeOnly);
      applyKeepClear();
      layoutMarks();
    },
    setCoarse(next) {
      const c = Boolean(next);
      if (c === coarse) return;
      coarse = c;
      if (loaded && map) {
        if (has(LIVE_IDS.bubbleShadow)) map.setPaintProperty?.(LIVE_IDS.bubbleShadow, "circle-radius", ["+", bubbleRadius(coarse), 1.5]);
        if (has(LIVE_IDS.bubbles)) map.setPaintProperty?.(LIVE_IDS.bubbles, "circle-radius", bubbleRadius(coarse));
        if (has(LIVE_IDS.oppBubbles)) map.setPaintProperty?.(LIVE_IDS.oppBubbles, "circle-radius", oppBubbleRadius(coarse));
      }
      // The lasso starts as the new primary pointer would; each gesture still goes by its own pointer.
      setLassoTaps(lassoInput(coarse) === "taps");
      layoutMarks();
    },
    setCreditsInUse(sources) {
      creditsInUse = new Set(sources);
      updateAttribution();
    },
    setCurrent(id) {
      current = id;
      for (const l of [LIVE_IDS.curHalo, LIVE_IDS.cur]) if (has(l)) map.setFilter(l, ["==", ["id"], id ?? -1]);
    },
    setOpen(id) {
      open = id;
      for (const l of [LIVE_IDS.openHalo, LIVE_IDS.open]) if (has(l)) map.setFilter(l, ["==", ["id"], id ?? -1]);
      applyOppClear();
    },
    pickAt,
    pointsInView() {
      const b = bounds();
      return b && layers.dots && options.index ? buildingsInBox(options.index, b, indexKeep) : [];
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
      options.container.removeEventListener?.("pointerdown", onPress as EventListener, true);
      for (const m of [...reportMarks, ...pinMarks]) if (m.on) m.marker.remove();
      reportMarks = [];
      pinMarks = [];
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
