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
import { MEASURE_CAVEAT, measureReading, TOOL_SHAPE, TOOL_WORDS, toolHint, TOOLS, type Tool, type ToolEvent, type ToolState } from "./tools";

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

/**
 * The rail for a tool state and a viewer: its buttons, its panels and the active tool's options. On a coarse pointer
 * (MT5, P10) the lasso's hint says to tap its corners (LASSO_TAP_HINT), and the keys footnote is left out: a phone has
 * no Enter or Esc to press.
 */
export function railModel(state: ToolState, opts: { role: MapRole; panel?: PanelId | null; coarse?: boolean; lassoInput?: "taps" | "drag-or-taps" | null }): RailModel {
  const allowed = toolsFor(opts.role);
  const coarse = Boolean(opts.coarse);
  // The lasso's options hint follows the pointer that last pressed the map with it (MT5's second check: a finger on a
  // touchscreen laptop taps the corners, a pen on a tablet drags), and the primary pointer until one has.
  const lassoTaps = opts.lassoInput ? opts.lassoInput === "taps" : coarse;
  const buttons = allowed.map((tool) => ({ tool, label: TOOL_WORDS[tool].label, hint: toolHint(tool, { coarse }), pressed: state.tool === tool, ariaPressed: state.tool === tool ? ("true" as const) : ("false" as const) }));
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
      hint: toolHint(tool, { coarse: tool === "lasso" ? lassoTaps : coarse }),
      undo: corners ? { label: OPTION_WORDS.undo, disabled: state.points.length === 0 } : null,
      finish: corners ? { label: OPTION_WORDS.finish, disabled: state.done || state.points.length < need } : null,
      cancel: { label: OPTION_WORDS.cancel },
      footnote: corners && !coarse ? OPTION_WORDS.footnote : null,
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

// ---- The phone (MT5, 2026-11-29; P10 Proposed: variant C, "one Tools button") -------------------------------------

/**
 * The Tools button's word (MT5; Proposed words): its visible text. At 600 px and narrower the rail is a tool grid this
 * one button opens, at the bottom left of the map box.
 */
export const TOOLS_BUTTON = "Tools";
/**
 * The Tools button's accessible name (MT5's check, 2026-11-29; Proposed words): the main navigation's Tools link and
 * the shell's Tools landmark are named "Tools" too, so the map's button says what its tools are for. It holds the
 * visible word, so speech and screen-reader users can still call it by what they see.
 */
export const TOOLS_BUTTON_LABEL = "Map tools";

/** What happens to the phone's tool grid: the Tools button, a tool or panel chosen in it, and the ways it closes. */
export type ToolGridEvent = "toggle" | "choose" | "panel" | "map" | "escape" | "pin" | "phone";

/**
 * Whether the tool grid is open after an event (MT5 §3): the Tools button opens and closes it (one tap toggles); it
 * closes when a tool or a panel is chosen in it, when the map is pressed (the press still reaches the map), on Esc,
 * when pin mode starts, and when the window crosses 600 px.
 */
export function toolGrid(open: boolean, event: ToolGridEvent): boolean {
  return event === "toggle" ? !open : false;
}

/** One step back on Esc (MT5 §9), most recent first. */
export type EscapeStep = "grid" | "shape" | "tool" | "card" | "panel";

/**
 * What Esc closes (MT5 §9): the open tool grid, then the shape being drawn, then the tool (back to Select), then the
 * building or note-pin card, then the open panel. On the phone (`phone`) an open panel stands over the tool's chip
 * (one sheet at a time), so it closes first after the grid: Esc never drops a shape the chip does not show. Null
 * leaves Esc to the pinned board: pin mode, then full screen.
 */
export function escapeStep(s: { grid: boolean; state: ToolState; card: boolean; panel: boolean; phone?: boolean }): EscapeStep | null {
  if (s.grid) return "grid";
  if (s.phone && s.panel) return "panel";
  if (s.state.points.length) return "shape";
  if (s.state.tool !== "select") return "tool";
  if (s.card) return "card";
  if (s.panel) return "panel";
  return null;
}

/** The phone's tapped-point rule (MT5 §3): the pan only happens with this much free map above the stack. */
export const PAN_MIN_STRIP_PX = 44;
/** A point this close above the stack's top counts as under it. */
export const PAN_NEAR_PX = 8;
/** Where a panned point lands: this far above the stack's top. */
export const PAN_LIFT_PX = 22;

/**
 * How far to pan the map up, in pixels, so a tapped point (a building whose card opens, a dropped pin) stays in view
 * above the phone's stack. Each part of the stack is tested on its own (MT5's check: the Tools button and the chip
 * beside it are two parts, so the map beside the chip and above the Tools button is free): a part holds the point when
 * the point lies in its column, at or below PAN_NEAR_PX above its top (the stack stands on the box's foot, so below a
 * part is the stack too). The pan is the least that clears the topmost part holding the point, putting the point
 * PAN_LIFT_PX above that part's top, and so above every part in its column. 0 when no part holds it, and when the
 * free strip between the band and that part (its top, in the map's own pixels) is under PAN_MIN_STRIP_PX. The zoom
 * never changes.
 */
export function panClearOfStack(point: { x: number; y: number }, parts: ReadonlyArray<{ left: number; top: number; right: number }> | null): number {
  const holding = (parts ?? []).filter((r) => point.x >= r.left && point.x <= r.right && point.y >= r.top - PAN_NEAR_PX);
  if (!holding.length) return 0;
  const top = Math.min(...holding.map((r) => r.top));
  if (top < PAN_MIN_STRIP_PX) return 0;
  return Math.round(point.y - (top - PAN_LIFT_PX));
}

/** How long after a finger leaves the map its browser-made mouse events can still arrive (MT5). */
export const GHOST_MS = 600;
/** How near the finger's lift those events land, in pixels. */
export const GHOST_PX = 30;

/**
 * Whether a mouse event on the phone's stack is the one a phone makes from a finger's tap on the map (MT5). A tap on
 * the map can grow the chip under the finger before the phone sends that tap's mouse events (a dropped pin opens its
 * note form; a third corner shows the reading), and those events would then press the chip's buttons or focus its
 * note field. So a mouse event that lands within GHOST_PX of where a finger left the map, within GHOST_MS, is dropped.
 */
export function isGhostOfMapTap(up: { at: number; x: number; y: number } | null, ev: { at: number; x: number; y: number }): boolean {
  return !!up && ev.at - up.at >= 0 && ev.at - up.at < GHOST_MS && Math.hypot(ev.x - up.x, ev.y - up.y) < GHOST_PX;
}

/** A finger that lifts within this many pixels of where it pressed made a tap, not a pan. */
export const TAP_MOVE_PX = 8;
/** ... and within this many milliseconds. */
export const TAP_MS = 500;

/**
 * Whether a finger's press and lift on the map made a tap (MT5): only a tap can grow the chip under the finger before
 * the phone sends its mouse events (isGhostOfMapTap). A pan that lifts over the chip is not one, so a real tap on the
 * chip just after it is never dropped.
 */
export function isMapTap(down: { at: number; x: number; y: number } | null, up: { at: number; x: number; y: number }): boolean {
  return !!down && up.at - down.at >= 0 && up.at - down.at <= TAP_MS && Math.hypot(up.x - down.x, up.y - down.y) <= TAP_MOVE_PX;
}

/**
 * Whether the phone's map wants the room of full screen (MT5, 2026-11-29; Proposed): a drawing tool, a panel or a card
 * is showing. In the pinned 320 px box (P2) the stack they make leaves the map a strip too thin to draw on, so choosing
 * one enters the pinned full screen, and it is left again when the last of them closes (draft/live-maps.ts rtRoom).
 */
export function needsRoom(s: { tool: Tool; panel: PanelId | null; card: boolean }): boolean {
  return s.tool !== "select" || s.panel !== null || s.card;
}

/**
 * A tablet's rail that scrolls (a coarse pointer above 600 px in a short window, such as 1024 x 600; MT5's check): the
 * height its padding box stops at, so every button it shows at rest shows whole (P3), the last one that fits followed
 * by `pad` px and never into the next. From the buttons' tops and bottoms in the rail's own pixels (scrolled to the
 * top) and the room it has. Null when every button fits, or none does (the rail is left as it is).
 */
export function wholeRailHeight(buttons: ReadonlyArray<{ top: number; bottom: number }>, room: number, pad: number): number | null {
  const fit = buttons.filter((b) => b.bottom <= room);
  if (!fit.length || fit.length === buttons.length) return null;
  const last = Math.max(...fit.map((b) => b.bottom));
  const next = Math.min(...buttons.filter((b) => b.bottom > room).map((b) => b.top));
  return Math.floor(Math.min(last + pad, next, room));
}

/** How far from a note pin's centre a tap opens it (P3: a finger's 30 px reach on a coarse pointer). */
export function notePinReach(coarse: boolean): number {
  return coarse ? 30 : 14;
}
/** A note pin's drawn radius: larger on a coarse pointer, so a finger can see what it taps. */
export function notePinRadius(coarse: boolean): number {
  return coarse ? 10 : 7;
}

/**
 * The arrow keys on the map toolbar (a role=toolbar: the rail above 600 px, the phone's tool grid): the button the
 * focus moves to, from the buttons' centres. Left and Right step through the buttons in order (wrapping); Up and Down
 * take the nearest button in the row above or below (the rail is one column, so they step too); Home and End the
 * first and the last. Null for any other key.
 */
export function toolbarArrow(centres: ReadonlyArray<{ x: number; y: number }>, i: number, key: string): number | null {
  const n = centres.length;
  if (!n || i < 0 || i >= n) return null;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  if (key === "ArrowRight") return (i + 1) % n;
  if (key === "ArrowLeft") return (i - 1 + n) % n;
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  const here = centres[i]!;
  const down = key === "ArrowDown";
  let best: { j: number; dy: number; dx: number } | null = null;
  centres.forEach((c, j) => {
    const dy = down ? c.y - here.y : here.y - c.y;
    if (j === i || dy < 4) return;
    const dx = Math.abs(c.x - here.x);
    if (!best || dy < best.dy - 4 || (Math.abs(dy - best.dy) <= 4 && dx < best.dx)) best = { j, dy, dx };
  });
  return best ? (best as { j: number }).j : i;
}
