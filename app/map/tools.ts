/**
 * The map tool rail's state (MT0, 2026-11-25; docs/plan/map-toolbar.md §3). One tool is active at a time; the map's
 * taps go to it, and only "select" (the default) passes taps to the dots, reports and pins as the map does today.
 * A pure reducer: the screen sends events, draws the state, and runs a finished shape's action.
 *
 * Esc (or the rail's same button) always backs out one step: a shape being drawn is dropped first, then the tool goes
 * back to Select. Nothing a tool draws is stored until the screen saves it through its own API.
 */

import { areaWords, distanceWords, pathLengthM, ringAreaM2, ringCrossesItself, simplify, type Position } from "./geometry";

/** The rail's tools, in its order. */
export const TOOLS = ["select", "measure-distance", "measure-area", "lasso", "territory", "pin"] as const;
export type Tool = (typeof TOOLS)[number];

/** Which tools draw a closed shape, an open line, a single point, or nothing. */
export const TOOL_SHAPE: Record<Tool, "none" | "line" | "ring" | "point"> = {
  select: "none",
  "measure-distance": "line",
  "measure-area": "ring",
  lasso: "ring",
  territory: "ring",
  pin: "point",
};

/** The rail's names, in a contractor's words. */
export const TOOL_WORDS: Record<Tool, { label: string; hint: string }> = {
  select: { label: "Select", hint: "Tap a dot, report or pin to open it." },
  "measure-distance": { label: "Measure distance", hint: "Tap points along the line. Double-tap or press Enter to finish." },
  "measure-area": { label: "Measure area", hint: "Tap the corners. Double-tap or press Enter to close the shape." },
  lasso: { label: "Lasso select", hint: "Drag around the buildings to select them, or tap corners and double-tap." },
  territory: { label: "Draw territory", hint: "Tap the territory's corners. Double-tap or press Enter to close it." },
  pin: { label: "Drop pin", hint: "Tap the map to drop a note pin." },
};

/** Map measurements are rough and internal: this line goes with every reading (plan §4). */
export const MEASURE_CAVEAT = "Map estimate, flat, from the map: not a roof measurement, and never on a customer document.";

export interface ToolState {
  tool: Tool;
  /** The positions placed so far for the active tool's shape. */
  points: Position[];
  /** True once a shape is finished and waiting for the screen's action (save, select, keep). */
  done: boolean;
  /** Why a finished shape cannot be used, in words (a crossing territory, too few corners). */
  problem: string | null;
}

export type ToolEvent =
  | { type: "choose"; tool: Tool }
  | { type: "tap"; at: Position }
  /** A freehand drag (the lasso): the whole path at once, thinned before it is kept. */
  | { type: "drag"; path: Position[] }
  | { type: "undo" }
  | { type: "finish" }
  | { type: "escape" }
  /** The screen has acted on a finished shape (saved, selected): start a new one with the same tool. */
  | { type: "consumed" };

export const INITIAL_TOOL_STATE: ToolState = { tool: "select", points: [], done: false, problem: null };

/** Thinning for a finger-drawn lasso: two metres keeps a house's edge and drops the jitter. */
export const LASSO_TOLERANCE_M = 2;

const fresh = (tool: Tool): ToolState => ({ tool, points: [], done: false, problem: null });

function check(tool: Tool, points: Position[]): string | null {
  const shape = TOOL_SHAPE[tool];
  if (shape === "line" && points.length < 2) return "A distance needs at least two points.";
  if (shape === "ring" && points.length < 3) return "A shape needs at least three corners.";
  if (shape === "ring" && ringCrossesItself(points)) return "The shape crosses itself. Undo a corner or draw it again.";
  return null;
}

export function toolReducer(state: ToolState, event: ToolEvent): ToolState {
  switch (event.type) {
    case "choose":
      // Choosing the active tool again backs out to Select, like Esc.
      return event.tool === state.tool && state.tool !== "select" ? fresh("select") : fresh(event.tool);
    case "tap": {
      const shape = TOOL_SHAPE[state.tool];
      if (shape === "none") return state;
      if (shape === "point") return { ...state, points: [event.at], done: true, problem: null };
      if (state.done) return { ...fresh(state.tool), points: [event.at] };
      return { ...state, points: [...state.points, event.at], problem: null };
    }
    case "drag": {
      if (state.tool !== "lasso" || event.path.length < 3) return state;
      const points = simplify(event.path, LASSO_TOLERANCE_M);
      return { ...state, points, done: true, problem: check(state.tool, points) };
    }
    case "undo":
      if (!state.points.length) return state;
      return { ...state, points: state.points.slice(0, -1), done: false, problem: null };
    case "finish": {
      const shape = TOOL_SHAPE[state.tool];
      if (shape !== "line" && shape !== "ring") return state;
      return { ...state, done: true, problem: check(state.tool, state.points) };
    }
    case "escape":
      if (state.points.length) return fresh(state.tool);
      return fresh("select");
    case "consumed":
      return fresh(state.tool);
  }
}

/** The reading a measure tool shows while drawing and when finished; null for the other tools. */
export function measureReading(state: ToolState): { value: string; caveat: string } | null {
  if (state.tool === "measure-distance" && state.points.length >= 2) {
    return { value: distanceWords(pathLengthM(state.points)), caveat: MEASURE_CAVEAT };
  }
  if (state.tool === "measure-area" && state.points.length >= 3) {
    return { value: areaWords(ringAreaM2(state.points)), caveat: MEASURE_CAVEAT };
  }
  return null;
}

/** The active shape as GeoJSON for the map's drawing layer: the line or ring so far, and its corners. */
export function drawingFeatures(state: ToolState) {
  const shape = TOOL_SHAPE[state.tool];
  const features: unknown[] = state.points.map((p, i) => ({ type: "Feature", properties: { role: "corner", i }, geometry: { type: "Point", coordinates: p } }));
  if (shape === "line" && state.points.length >= 2) {
    features.push({ type: "Feature", properties: { role: "line" }, geometry: { type: "LineString", coordinates: state.points } });
  }
  if (shape === "ring" && state.points.length >= 2) {
    const closed = state.done || state.points.length >= 3;
    const coords = closed ? [...state.points, state.points[0]!] : state.points;
    features.push({
      type: "Feature",
      properties: { role: closed && state.points.length >= 3 ? "ring" : "line", problem: !!state.problem },
      geometry: closed && state.points.length >= 3 ? { type: "Polygon", coordinates: [coords] } : { type: "LineString", coordinates: coords },
    });
  }
  return { type: "FeatureCollection", features };
}
