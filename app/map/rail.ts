/**
 * The map toolbar's rail, as words and states (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §4.2 T16 to
 * T22, §6.2 C1, C2 and C6, §7 M3 and M5, §9 RO4; Carson's answers of 2026-11-28, decisions 2 (a), 3, 5 and 6 (a)). The
 * draft and the AWS app both draw the rail from this model, so they show the same words. Pure code: no MapLibre, no
 * DOM.
 *
 * Roles (RO4 with decision 6 (a)): Select, Measure distance, Measure area and Lasso select go to every Maps role,
 * since nothing is saved; Drop pin goes to Owner/Admin, Sales and the Project manager; Draw territory to Owner/Admin
 * only. The General contractor's Maps access is read only, so he gets the four viewing tools. Crew have no Maps access
 * and get no rail, and so does any role this module does not know (the narrowest choice, §13). A tool a role may not
 * use is not shown (T17).
 */

import { edgeLengthLines } from "./geolibre/edge-lengths";
import { headingRows } from "./geolibre/heading";
import { isEditableTarget } from "./geolibre/keys";
import { ringCrossesItself, type Position } from "./geometry";
import { MEASURE_CAVEAT, measureReading, TOOL_SHAPE, TOOL_WORDS, TOOLS, type Tool, type ToolEvent, type ToolState } from "./tools";

/** Roles as the pinned design names them ("owner", "admin", "sales", "pm", "gc"), plus the server's "owner_admin" and "crew". */
export type MapRole = "owner" | "admin" | "owner_admin" | "sales" | "pm" | "gc" | "crew";

const OWNER_ADMIN = new Set<string>(["owner", "admin", "owner_admin"]);
const MAPS_DO = new Set<string>(["owner", "admin", "owner_admin", "sales", "pm"]);
/** Every role with Maps access (RO1). Anything else, Crew and the obsolete "estimator" included, gets none. */
const MAPS_ROLES = new Set<string>(["owner", "admin", "owner_admin", "sales", "pm", "gc"]);

/** The rail's name (T16, Carson 2026-11-25: "map toolbar"), for its `aria-label`. */
export const RAIL_LABEL = "Map toolbar";

/**
 * Whether a role has Maps access at all (RO1: Crew have none). An allow-list, so a role this module does not know, such
 * as the server's obsolete "estimator", gets no rail; the AWS screen maps the server's roles onto these explicitly.
 */
export function hasMaps(role: MapRole): boolean {
  return MAPS_ROLES.has(role);
}

/** The tools a role may use, in the rail's order. */
export function toolsFor(role: MapRole): Tool[] {
  if (!hasMaps(role)) return [];
  return TOOLS.filter((t) => (t === "territory" ? OWNER_ADMIN.has(role) : t === "pin" ? MAPS_DO.has(role) : true));
}

// ---- Panels (T18) -------------------------------------------------------------------------------------------------

/**
 * The rail's panels (T18). The storm tools are not here: with Carson's decision 2 (a) line of 2026-11-28 they join the
 * pinned Storms tab of the list column (S1 the date picker, S2 several days, S4 the storm filter), so the rail has no
 * second Storms panel. "Filters" replaces the mock-up's "Layers and filters", so the pinned "Layers" stays the only
 * Layers control.
 */
export const PANELS = [
  { id: "filters", label: "Filters" },
  { id: "heatmap", label: "Heatmap" },
] as const;
export type PanelId = (typeof PANELS)[number]["id"];

/**
 * The panels a role sees. Filters goes to every Maps role. The door-knock heatmap is company-wide canvass activity
 * (O19); the General contractor does not canvass (D113), so it is not offered to him (a session choice).
 */
export function panelsFor(role: MapRole): PanelId[] {
  if (!hasMaps(role)) return [];
  return PANELS.map((p) => p.id).filter((id) => id !== "heatmap" || MAPS_DO.has(role));
}

/** One panel open at a time (T18): pressing the open panel closes it; pressing another opens that one instead. */
export function togglePanel(open: PanelId | null, id: PanelId): PanelId | null {
  return open === id ? null : id;
}

/** The Filters panel's assignee filter (C6): its label and choices. */
export const ASSIGNEE_LABEL = "Assigned to";
export type AssigneeChoice = "Everyone" | "Me" | "Nobody";

/**
 * The assignee filter's choices for a role (C6 with decision 6 (a)): it shows assignments, never anyone's knock
 * history. Owner/Admin and the Project manager get Everyone, Me and Nobody; Sales get Me and Nobody; the General
 * contractor is not offered it (an empty list: no filter shows), and neither is a role without Maps.
 */
export function assigneeOptions(role: MapRole): AssigneeChoice[] {
  if (OWNER_ADMIN.has(role) || role === "pm") return ["Everyone", "Me", "Nobody"];
  if (role === "sales") return ["Me", "Nobody"];
  return [];
}

// ---- Words for selections and territories (C1, C2) ---------------------------------------------------------------

/** The most buildings one selection lists (C1). */
export const SELECTION_CAP = 2000;
/** The pinned note that goes with every selection (C1). */
export const SELECTION_NOTE = "A selection is a list to look at. It never creates leads.";

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * A lasso's count (C1): "{n} residential buildings selected"; past the cap "the first 2,000 of {n} residential
 * buildings"; while the total is still being counted "{n} or more residential buildings". Never a part shown as the
 * total (R1). The cap is the server's list (C1 "lists at most 2,000 buildings"); a screen that lists nothing and has
 * counted the whole shape itself (the static draft) passes `listCap: Infinity`, so no list is implied.
 */
export function lassoCountWords(sel: { count: number; complete: boolean }, opts: { listCap?: number } = {}): string {
  const cap = opts.listCap ?? SELECTION_CAP;
  if (!sel.complete) return `${fmt(sel.count)} or more residential buildings`;
  if (sel.count > cap) return `the first ${fmt(cap)} of ${fmt(sel.count)} residential buildings`;
  return sel.count === 1 ? "1 residential building selected" : `${fmt(sel.count)} residential buildings selected`;
}

/** A drawn territory's count (C2): "{n} residential buildings inside". */
export function territoryCountWords(n: number): string {
  return n === 1 ? "1 residential building inside" : `${fmt(n)} residential buildings inside`;
}

// ---- The options panel (T21) and the readout (M3, M5) ------------------------------------------------------------

export const OPTION_WORDS = {
  undo: "Undo corner",
  finish: "Finish",
  cancel: "Cancel",
  footnote: "Double-tap or Enter finishes. Esc drops the shape, then the tool.",
} as const;

export interface RailButton {
  tool: Tool;
  label: string;
  hint: string;
  pressed: boolean;
  /** For the button's `aria-pressed`. */
  ariaPressed: "true" | "false";
}

export interface RailReading {
  /** "Distance" or "Area" (M3). */
  label: "Distance" | "Area";
  /** In a contractor's words, from geometry.ts: feet then miles, square feet then acres; never "squares". */
  value: string;
  /** MEASURE_CAVEAT, with every reading. */
  caveat: string;
}

export interface RailOptions {
  tool: Tool;
  /** The tool's name and hint (TOOL_WORDS). */
  name: string;
  hint: string;
  /**
   * "Undo corner": null only for Drop pin, which has no corners. The lasso has corners too: tapped ones, or the corners
   * its dragged path is thinned to.
   */
  undo: { label: string; disabled: boolean } | null;
  /** "Finish": null for Drop pin, which finishes by itself. */
  finish: { label: string; disabled: boolean } | null;
  cancel: { label: string };
  footnote: string | null;
  /** The measure reading, or null when there is none to give (no number shows without one, R1). */
  reading: RailReading | null;
  /** On a measured distance: [["Heading", "270° W"]] and, only where it differs, the final heading (M5). */
  headings: Array<[string, string]>;
  /**
   * On a measured area and a drawn territory: one labelled line per side, in feet and, from a tenth of a mile, miles
   * (geometry.ts distanceWords; M3, M5, G1), for the engine's setSideLengths. Null for other tools or before there are
   * three corners.
   */
  sideLengths: ReturnType<typeof edgeLengthLines> | null;
  /**
   * MEASURE_CAVEAT whenever the panel shows a map estimate of any kind: a reading, side lengths or a heading (M3: every
   * reading shows the caveat, and side lengths and headings are readings too). Null when nothing measured shows.
   */
  caveat: string | null;
  /** Why the finished shape cannot be used (T20), or null. */
  problem: string | null;
}

export interface RailModel {
  label: string;
  /** True for the General contractor: viewing tools only (decision 6 (a), RO4). */
  readOnly: boolean;
  buttons: RailButton[];
  panels: Array<{ id: PanelId; label: string; open: boolean; ariaExpanded: "true" | "false" }>;
  /** The active tool's panel; null while Select is active. */
  options: RailOptions | null;
}

const closed = (points: readonly Position[]): Position[] => (points.length ? [...points, points[0]!] : []);

/** The side-length lines of a ring of corners, in feet then miles. */
export function ringSideLengths(points: readonly Position[]): ReturnType<typeof edgeLengthLines> | null {
  if (points.length < 3) return null;
  return edgeLengthLines([{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [closed(points)] } }]);
}

/**
 * The measure reading for a tool and its corners, or null where no true number can be given (M3, R1): a distance
 * needs two points, and an area three corners and a ring that does not cross itself (a crossing ring's area is wrong,
 * and can even come out as zero). Use it for the panel and for a running reading alike: while drawing, pass the
 * engine's onDrawLive positions, the pointer's included.
 */
export function measureReadout(tool: Tool, points: readonly Position[]): RailReading | null {
  if (tool === "measure-area" && ringCrossesItself(points)) return null;
  const reading = measureReading({ tool, points: [...points], done: false, problem: null });
  if (!reading) return null;
  return { label: tool === "measure-distance" ? "Distance" : "Area", value: reading.value, caveat: reading.caveat };
}

/** Whether a tool places corners one by one (Undo corner, Finish, Enter and Backspace apply). */
const hasCorners = (tool: Tool) => TOOL_SHAPE[tool] === "line" || TOOL_SHAPE[tool] === "ring";

/** The rail for a tool state and a viewer: its buttons, its panels and the active tool's options. */
export function railModel(state: ToolState, opts: { role: MapRole; panel?: PanelId | null }): RailModel {
  const allowed = toolsFor(opts.role);
  const buttons = allowed.map((tool) => ({ tool, label: TOOL_WORDS[tool].label, hint: TOOL_WORDS[tool].hint, pressed: state.tool === tool, ariaPressed: state.tool === tool ? ("true" as const) : ("false" as const) }));
  const panels = panelsFor(opts.role).map((id) => {
    const open = opts.panel === id;
    return { id, label: PANELS.find((p) => p.id === id)!.label, open, ariaExpanded: open ? ("true" as const) : ("false" as const) };
  });
  const tool = allowed.includes(state.tool) ? state.tool : "select";
  let options: RailOptions | null = null;
  if (tool !== "select") {
    const corners = hasCorners(tool);
    const need = TOOL_SHAPE[tool] === "line" ? 2 : 3;
    // A shape with a problem gives no number (R1), whatever the corners would measure.
    const reading = state.problem ? null : measureReadout(tool, state.points);
    const headings = tool === "measure-distance" ? headingRows(state.points) : [];
    const sideLengths = tool === "measure-area" || tool === "territory" ? ringSideLengths(state.points) : null;
    options = {
      tool,
      name: TOOL_WORDS[tool].label,
      hint: TOOL_WORDS[tool].hint,
      undo: corners ? { label: OPTION_WORDS.undo, disabled: state.points.length === 0 } : null,
      finish: corners ? { label: OPTION_WORDS.finish, disabled: state.done || state.points.length < need } : null,
      cancel: { label: OPTION_WORDS.cancel },
      footnote: corners ? OPTION_WORDS.footnote : null,
      reading,
      headings,
      sideLengths,
      caveat: reading || headings.length || sideLengths?.features.length ? MEASURE_CAVEAT : null,
      problem: state.problem,
    };
  }
  return { label: RAIL_LABEL, readOnly: opts.role === "gc", buttons, panels, options };
}

/**
 * The rail's keys (T14, T22, G7): Esc backs out one step (the shape, then the tool); Enter finishes a line or a shape;
 * Backspace undoes a corner. Keys typed in a field, a text area, a select or editable text are never taken. There are
 * no single-letter tool keys: the shell already uses "/", "?", "t" and "n". Returns the event to send, or null when
 * the key is not the rail's (so Esc falls through to pin mode and full screen, as pinned). The screen sends it
 * through the engine's drawCancel, drawFinish or drawUndo, which keep terra-draw and the reducer together.
 */
export function railKeyEvent(e: { key: string; target?: EventTarget | null }, state: ToolState): ToolEvent | null {
  if (isEditableTarget(e.target ?? null)) return null;
  const corners = hasCorners(state.tool);
  if (e.key === "Escape" || e.key === "Esc") return state.points.length || state.tool !== "select" ? { type: "escape" } : null;
  if (e.key === "Enter") return corners && state.points.length && !state.done ? { type: "finish" } : null;
  if (e.key === "Backspace") return corners && state.points.length ? { type: "undo" } : null;
  return null;
}
