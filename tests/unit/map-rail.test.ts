// The map toolbar's rail (2026-11-28; docs/plan/map-toolbar-spec.md T16 to T22, C1, C2, C6, M3, M5, RO4; decisions
// 2 (a) and 6 (a)): buttons by role, the panels, the assignee filter, the options panel words, the measure readout and
// the keys.
import { afterEach, describe, expect, it } from "vitest";

import { distanceWords, type Position } from "../../app/map/geometry";
import {
  assigneeOptions,
  escapeStep,
  GHOST_MS,
  GHOST_PX,
  hasMaps,
  isGhostOfMapTap,
  isMapTap,
  lassoCountWords,
  measureReadout,
  needsRoom,
  notePinRadius,
  notePinReach,
  OPTION_WORDS,
  PAN_LIFT_PX,
  PAN_MIN_STRIP_PX,
  PAN_NEAR_PX,
  panClearOfStack,
  PANELS,
  panelsFor,
  railKeyEvent,
  railModel,
  ringSideLengths,
  SELECTION_NOTE,
  TAP_MOVE_PX,
  TAP_MS,
  territoryCountWords,
  toolbarArrow,
  toolGrid,
  togglePanel,
  TOOLS_BUTTON,
  TOOLS_BUTTON_LABEL,
  wholeRailHeight,
  toolsFor,
  type MapRole,
  type ToolGridEvent,
} from "../../app/map/rail";
import { INITIAL_TOOL_STATE, LASSO_TAP_HINT, MEASURE_CAVEAT, TAP_HINTS, TOOL_WORDS, TOOLS, toolReducer, type ToolEvent, type ToolState } from "../../app/map/tools";

const LNG = -96.73;
const LAT = 43.55;
const dLat = 100 / 111_195;
const dLng = dLat / Math.cos((LAT * Math.PI) / 180);
const run = (events: ToolEvent[], start: ToolState = INITIAL_TOOL_STATE) => events.reduce(toolReducer, start);
const tap = (at: Position): ToolEvent => ({ type: "tap", at });

describe("buttons by role (RO4, decision 6 (a))", () => {
  it("gives Owner/Admin all six tools, in the rail's order, with the TOOL_WORDS labels", () => {
    for (const role of ["owner", "admin", "owner_admin"] as const) expect(toolsFor(role)).toEqual([...TOOLS]);
    const m = railModel(INITIAL_TOOL_STATE, { role: "owner" });
    expect(m.buttons.map((b) => b.label)).toEqual(["Select", "Measure distance", "Measure area", "Lasso select", "Draw territory", "Drop pin"]);
    expect(m.buttons.map((b) => b.hint)).toEqual(TOOLS.map((t) => TOOL_WORDS[t].hint));
    expect(m.label).toBe("Map toolbar");
    expect(m.readOnly).toBe(false);
  });

  it("gives Sales and the Project manager Drop pin but not Draw territory", () => {
    for (const role of ["sales", "pm"] as const) expect(toolsFor(role)).toEqual(["select", "measure-distance", "measure-area", "lasso", "pin"]);
  });

  it("gives the General contractor the viewing tools only, read only", () => {
    expect(toolsFor("gc")).toEqual(["select", "measure-distance", "measure-area", "lasso"]);
    expect(railModel(INITIAL_TOOL_STATE, { role: "gc" }).readOnly).toBe(true);
  });

  it("gives Crew no rail (no Maps access)", () => {
    const m = railModel(INITIAL_TOOL_STATE, { role: "crew" });
    expect(m.buttons).toEqual([]);
    expect(m.panels).toEqual([]);
  });

  it("gives a role it does not know no rail: the server's obsolete estimator, or anything else (the narrowest choice)", () => {
    for (const role of ["estimator", "", "Owner", "guest"] as unknown as MapRole[]) {
      expect(hasMaps(role)).toBe(false);
      expect(toolsFor(role)).toEqual([]);
      expect(panelsFor(role)).toEqual([]);
      expect(assigneeOptions(role)).toEqual([]);
      const m = railModel(run([{ type: "choose", tool: "measure-area" }]), { role });
      expect(m.buttons).toEqual([]);
      expect(m.options).toBeNull();
    }
    for (const role of ["owner", "admin", "owner_admin", "sales", "pm", "gc"] as const) expect(hasMaps(role)).toBe(true);
  });

  it("presses the active tool only", () => {
    const m = railModel(run([{ type: "choose", tool: "measure-area" }]), { role: "sales" });
    expect(m.buttons.filter((b) => b.pressed).map((b) => b.tool)).toEqual(["measure-area"]);
    expect(m.buttons.map((b) => b.ariaPressed)).toEqual(["false", "false", "true", "false", "false"]);
  });

  it("shows no options for a tool the role may not use", () => {
    expect(railModel(run([{ type: "choose", tool: "territory" }]), { role: "gc" }).options).toBeNull();
  });
});

describe("panels (T18)", () => {
  it("names Filters and Heatmap, one open at a time; the storm tools are in the Storms tab (decision 2 (a))", () => {
    expect(PANELS.map((p) => p.label)).toEqual(["Filters", "Heatmap"]);
    let open = togglePanel(null, "filters");
    expect(open).toBe("filters");
    open = togglePanel(open, "heatmap");
    expect(open).toBe("heatmap");
    expect(togglePanel(open, "heatmap")).toBeNull();
    const m = railModel(INITIAL_TOOL_STATE, { role: "owner", panel: "filters" });
    expect(m.panels.map((p) => [p.label, p.open, p.ariaExpanded])).toEqual([
      ["Filters", true, "true"],
      ["Heatmap", false, "false"],
    ]);
  });

  it("keeps the door-knock heatmap from the General contractor, who does not canvass", () => {
    expect(panelsFor("gc")).toEqual(["filters"]);
    expect(panelsFor("sales")).toEqual(["filters", "heatmap"]);
  });
});

describe("the assignee filter (C6, decision 6 (a))", () => {
  it("offers Everyone, Me and Nobody to Owner/Admin and the PM, Me and Nobody to Sales, and nothing to the GC or Crew", () => {
    for (const role of ["owner", "admin", "owner_admin", "pm"] as const) expect(assigneeOptions(role)).toEqual(["Everyone", "Me", "Nobody"]);
    expect(assigneeOptions("sales")).toEqual(["Me", "Nobody"]);
    expect(assigneeOptions("gc")).toEqual([]);
    expect(assigneeOptions("crew")).toEqual([]);
  });
});

describe("the options panel (T21) and the readout (M3, M5)", () => {
  it("shows nothing while Select is active", () => {
    expect(railModel(INITIAL_TOOL_STATE, { role: "owner" }).options).toBeNull();
  });

  it("gives the name, hint, the three buttons and the footnote", () => {
    const o = railModel(run([{ type: "choose", tool: "measure-distance" }]), { role: "owner" }).options!;
    expect(o.name).toBe("Measure distance");
    expect(o.hint).toBe(TOOL_WORDS["measure-distance"].hint);
    expect(o.undo).toEqual({ label: "Undo corner", disabled: true });
    expect(o.finish).toEqual({ label: "Finish", disabled: true });
    expect(o.cancel).toEqual({ label: "Cancel" });
    expect(o.footnote).toBe("Double-tap or Enter finishes. Esc drops the shape, then the tool.");
    expect(OPTION_WORDS).toEqual({ undo: "Undo corner", finish: "Finish", cancel: "Cancel", footnote: "Double-tap or Enter finishes. Esc drops the shape, then the tool." });
    expect(o.reading).toBeNull();
  });

  it("reads a distance with its caveat and heading", () => {
    const a: Position = [LNG, LAT];
    const b: Position = [LNG - dLng, LAT];
    const o = railModel(run([{ type: "choose", tool: "measure-distance" }, tap(a), tap(b)]), { role: "gc" }).options!;
    expect(o.reading!.label).toBe("Distance");
    expect(o.reading!.value).toMatch(/^32\d ft$/);
    expect(distanceWords(100)).toBe("328 ft");
    expect(o.reading!.caveat).toBe(MEASURE_CAVEAT);
    expect(o.caveat).toBe(MEASURE_CAVEAT);
    expect(o.headings).toEqual([["Heading", "270° W"]]);
    expect(o.sideLengths).toBeNull();
    expect(o.undo!.disabled).toBe(false);
    expect(o.finish!.disabled).toBe(false);
  });

  it("reads an area with side lengths in feet, never squares", () => {
    // A 30 m square: about 9,690 sq ft, under a quarter acre, so it reads in square feet.
    const s = 0.3;
    const corners: Position[] = [[LNG, LAT], [LNG + s * dLng, LAT], [LNG + s * dLng, LAT + s * dLat], [LNG, LAT + s * dLat]];
    const o = railModel(run([{ type: "choose", tool: "measure-area" }, ...corners.map(tap), { type: "finish" }]), { role: "owner" }).options!;
    expect(o.reading!.label).toBe("Area");
    expect(o.reading!.value).toMatch(/^9,6\d\d sq ft$/);
    expect(o.reading!.value).not.toMatch(/square/i);
    expect(o.sideLengths!.features).toHaveLength(4);
    for (const f of o.sideLengths!.features) expect(f.properties.label).toMatch(/^9\d ft$/);
    expect(o.headings).toEqual([]);
    expect(o.caveat).toBe(MEASURE_CAVEAT);
    expect(o.finish!.disabled).toBe(true);
    expect(o.problem).toBeNull();
  });

  it("shows no number for an area that crosses itself, while drawing or finished (M3, R1)", () => {
    // A bow-tie: its shoelace area is wrong and can come out as zero.
    const bow: Position[] = [[LNG, LAT], [LNG + dLng, LAT + dLat], [LNG + dLng, LAT], [LNG, LAT + dLat]];
    const drawing = railModel(run([{ type: "choose", tool: "measure-area" }, ...bow.map(tap)]), { role: "gc" }).options!;
    expect(drawing.problem).toBeNull();
    expect(drawing.reading).toBeNull();
    const finished = railModel(run([{ type: "choose", tool: "measure-area" }, ...bow.map(tap), { type: "finish" }]), { role: "gc" }).options!;
    expect(finished.problem).toBe("The shape crosses itself. Undo a corner or draw it again.");
    expect(finished.reading).toBeNull();
    // The side lengths still show, so the caveat does too.
    expect(finished.sideLengths!.features.length).toBeGreaterThan(0);
    expect(finished.caveat).toBe(MEASURE_CAVEAT);
    // The running reading follows the same rule, the pointer's position included.
    expect(measureReadout("measure-area", bow)).toBeNull();
    expect(measureReadout("measure-area", [bow[0]!, bow[2]!, bow[1]!, bow[3]!])).toMatchObject({ label: "Area", caveat: MEASURE_CAVEAT });
    expect(measureReadout("measure-distance", [bow[0]!])).toBeNull();
    expect(measureReadout("measure-distance", bow.slice(0, 2))).toMatchObject({ label: "Distance" });
    expect(measureReadout("territory", bow.slice(0, 3))).toBeNull();
  });

  it("gives a territory its side lengths and passes the shape problem on (T20)", () => {
    const crossing: Position[] = [[LNG, LAT], [LNG + dLng, LAT + dLat], [LNG + dLng, LAT], [LNG, LAT + dLat]];
    const o = railModel(run([{ type: "choose", tool: "territory" }, ...crossing.map(tap), { type: "finish" }]), { role: "admin" }).options!;
    expect(o.problem).toBe("The shape crosses itself. Undo a corner or draw it again.");
    expect(o.sideLengths!.features.length).toBeGreaterThan(0);
    expect(o.reading).toBeNull();
    // Side lengths are map estimates too, so the territory's carry the caveat (M3).
    expect(o.caveat).toBe(MEASURE_CAVEAT);
    const few = railModel(run([{ type: "choose", tool: "territory" }, tap([LNG, LAT]), { type: "finish" }]), { role: "owner" }).options!;
    expect(few.problem).toBe("A shape needs at least three corners.");
    expect(few.caveat).toBeNull();
    expect(ringSideLengths([[LNG, LAT]])).toBeNull();
  });

  it("gives Drop pin no corner buttons, only Cancel, and nothing measured", () => {
    const o = railModel(run([{ type: "choose", tool: "pin" }]), { role: "owner" }).options!;
    expect(o.undo).toBeNull();
    expect(o.finish).toBeNull();
    expect(o.footnote).toBeNull();
    expect(o.cancel.label).toBe("Cancel");
    expect(o.caveat).toBeNull();
  });

  it("gives the lasso corners, as its hint promises: tapped, or the corners a drag is thinned to (T17, T21)", () => {
    expect(TOOL_WORDS.lasso.hint).toBe("Drag around the buildings to select them, or tap corners and double-tap.");
    const empty = railModel(run([{ type: "choose", tool: "lasso" }]), { role: "gc" }).options!;
    expect(empty.undo).toEqual({ label: "Undo corner", disabled: true });
    expect(empty.finish).toEqual({ label: "Finish", disabled: true });
    expect(empty.footnote).toBe(OPTION_WORDS.footnote);
    const corners: Position[] = [[LNG, LAT], [LNG + dLng, LAT], [LNG + dLng, LAT + dLat]];
    const tapped = railModel(run([{ type: "choose", tool: "lasso" }, ...corners.map(tap)]), { role: "gc" }).options!;
    expect(tapped.undo!.disabled).toBe(false);
    expect(tapped.finish!.disabled).toBe(false);
    expect(tapped.reading).toBeNull();
    expect(tapped.caveat).toBeNull();
    // A crossing lasso's words point to Undo corner, which the lasso has.
    const bow: Position[] = [[LNG, LAT], [LNG + dLng, LAT + dLat], [LNG + dLng, LAT], [LNG, LAT + dLat]];
    const crossed = railModel(run([{ type: "choose", tool: "lasso" }, { type: "drag", path: [...bow, bow[0]!] }]), { role: "owner" }).options!;
    expect(crossed.problem).toBe("The shape crosses itself. Undo a corner or draw it again.");
    expect(crossed.undo!.disabled).toBe(false);
  });
});

describe("selection and territory counts (C1, C2)", () => {
  it("says a count as the spec does, never a part as the total", () => {
    expect(lassoCountWords({ count: 386, complete: true })).toBe("386 residential buildings selected");
    expect(lassoCountWords({ count: 1, complete: true })).toBe("1 residential building selected");
    expect(lassoCountWords({ count: 12_480, complete: true })).toBe("the first 2,000 of 12,480 residential buildings");
    expect(lassoCountWords({ count: 2000, complete: false })).toBe("2,000 or more residential buildings");
    // A screen that lists nothing and has counted the whole shape (the static draft) never implies a 2,000-row list.
    expect(lassoCountWords({ count: 4333, complete: true }, { listCap: Infinity })).toBe("4,333 residential buildings selected");
    expect(territoryCountWords(212)).toBe("212 residential buildings inside");
    expect(SELECTION_NOTE).toBe("A selection is a list to look at. It never creates leads.");
  });
});

describe("keys (T14, T22)", () => {
  const original = (globalThis as { HTMLElement?: unknown }).HTMLElement;
  afterEach(() => {
    (globalThis as { HTMLElement?: unknown }).HTMLElement = original;
  });

  it("backs out one step with Esc, finishes with Enter and undoes with Backspace", () => {
    const drawing = run([{ type: "choose", tool: "measure-distance" }, tap([LNG, LAT])]);
    expect(railKeyEvent({ key: "Escape" }, drawing)).toEqual({ type: "escape" });
    expect(railKeyEvent({ key: "Enter" }, drawing)).toEqual({ type: "finish" });
    expect(railKeyEvent({ key: "Backspace" }, drawing)).toEqual({ type: "undo" });
    const empty = run([{ type: "choose", tool: "measure-area" }]);
    expect(railKeyEvent({ key: "Escape" }, empty)).toEqual({ type: "escape" });
    expect(railKeyEvent({ key: "Enter" }, empty)).toBeNull();
    // The lasso takes Enter and Backspace for its tapped corners.
    const lasso = run([{ type: "choose", tool: "lasso" }, tap([LNG, LAT])]);
    expect(railKeyEvent({ key: "Enter" }, lasso)).toEqual({ type: "finish" });
    expect(railKeyEvent({ key: "Backspace" }, lasso)).toEqual({ type: "undo" });
    const pin = run([{ type: "choose", tool: "pin" }, tap([LNG, LAT])]);
    expect(railKeyEvent({ key: "Enter" }, pin)).toBeNull();
    expect(railKeyEvent({ key: "Backspace" }, pin)).toBeNull();
  });

  it("leaves Esc to pin mode and full screen while Select has nothing drawn, and takes no letter keys", () => {
    expect(railKeyEvent({ key: "Escape" }, INITIAL_TOOL_STATE)).toBeNull();
    expect(railKeyEvent({ key: "Enter" }, INITIAL_TOOL_STATE)).toBeNull();
    for (const key of ["t", "n", "/", "?", "m", "l"]) expect(railKeyEvent({ key }, run([{ type: "choose", tool: "measure-area" }]))).toBeNull();
  });

  it("ignores keys typed in a field", () => {
    class FakeElement {
      constructor(public tagName: string, public isContentEditable = false) {}
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = FakeElement;
    const drawing = run([{ type: "choose", tool: "measure-distance" }, tap([LNG, LAT])]);
    expect(railKeyEvent({ key: "Backspace", target: new FakeElement("INPUT") as unknown as EventTarget }, drawing)).toBeNull();
    expect(railKeyEvent({ key: "Escape", target: new FakeElement("DIV", true) as unknown as EventTarget }, drawing)).toBeNull();
    expect(railKeyEvent({ key: "Escape", target: new FakeElement("DIV") as unknown as EventTarget }, drawing)).toEqual({ type: "escape" });
  });
});

describe("the phone (MT5, 2026-11-29; P10 Proposed)", () => {
  it("names the Tools button with its Proposed words: it shows Tools and is named Map tools (MT5's check)", () => {
    expect(TOOLS_BUTTON).toBe("Tools");
    expect(TOOLS_BUTTON_LABEL).toBe("Map tools");
    // The accessible name holds the visible word (label in name), so a speech user can call it by what it shows.
    expect(TOOLS_BUTTON_LABEL.toLowerCase()).toContain(TOOLS_BUTTON.toLowerCase());
  });

  it("gives the lasso its tap hint on a coarse pointer, in the button and the panel, and leaves out the keys footnote", () => {
    const lasso = run([{ type: "choose", tool: "lasso" }]);
    const coarse = railModel(lasso, { role: "owner", coarse: true });
    expect(coarse.buttons.find((b) => b.tool === "lasso")!.hint).toBe(LASSO_TAP_HINT);
    expect(coarse.options!.hint).toBe(LASSO_TAP_HINT);
    expect(coarse.options!.footnote).toBeNull();
    // Every other word is the same, and the buttons are the same tools in the same order.
    expect(coarse.buttons.map((b) => b.label)).toEqual(railModel(lasso, { role: "owner" }).buttons.map((b) => b.label));
    expect(coarse.buttons.map((b) => b.hint)).toEqual(TOOLS.map((t) => TAP_HINTS[t] ?? TOOL_WORDS[t].hint));
    expect(coarse.buttons.map((b) => b.hint).join(" ")).not.toMatch(/Enter/);
    expect(coarse.options!.undo).toEqual({ label: "Undo corner", disabled: true });
    expect(coarse.options!.finish).toEqual({ label: "Finish", disabled: true });
    for (const tool of ["measure-distance", "measure-area", "territory"] as const) {
      expect(railModel(run([{ type: "choose", tool }]), { role: "owner", coarse: true }).options!.footnote).toBeNull();
      expect(railModel(run([{ type: "choose", tool }]), { role: "owner", coarse: false }).options!.footnote).toBe(OPTION_WORDS.footnote);
    }
    // With a mouse, the hint and the footnote are as they were.
    const fine = railModel(lasso, { role: "owner" }).options!;
    expect(fine.hint).toBe(TOOL_WORDS.lasso.hint);
    expect(fine.footnote).toBe(OPTION_WORDS.footnote);
    // MT5's second check: the lasso's options hint follows the pointer that last pressed the map with it. A finger on a
    // touchscreen laptop (a fine primary pointer) gets the tap hint, since its drag pans; a pen on a phone gets the drag
    // hint. The buttons' hints, the footnote and every other tool's hint still follow the primary pointer.
    const finger = railModel(lasso, { role: "owner", lassoInput: "taps" });
    expect(finger.options!.hint).toBe(LASSO_TAP_HINT);
    expect(finger.options!.footnote).toBe(OPTION_WORDS.footnote);
    expect(finger.buttons.find((b) => b.tool === "lasso")!.hint).toBe(TOOL_WORDS.lasso.hint);
    expect(railModel(lasso, { role: "owner", lassoInput: "drag-or-taps" }).options!.hint).toBe(TOOL_WORDS.lasso.hint);
    const pen = railModel(lasso, { role: "owner", coarse: true, lassoInput: "drag-or-taps" });
    expect(pen.options!.hint).toBe(TOOL_WORDS.lasso.hint);
    expect(pen.options!.footnote).toBeNull();
    expect(railModel(lasso, { role: "owner", coarse: true, lassoInput: null }).options!.hint).toBe(LASSO_TAP_HINT);
    const area = run([{ type: "choose", tool: "measure-area" }]);
    expect(railModel(area, { role: "owner", lassoInput: "taps" }).options!.hint).toBe(TOOL_WORDS["measure-area"].hint);
  });

  it("opens and closes the tool grid with the Tools button, and closes it on every other event", () => {
    expect(toolGrid(false, "toggle")).toBe(true);
    expect(toolGrid(true, "toggle")).toBe(false);
    for (const e of ["choose", "panel", "map", "escape", "pin", "phone"] as ToolGridEvent[]) {
      expect(toolGrid(true, e), e).toBe(false);
      expect(toolGrid(false, e), e).toBe(false);
    }
  });

  it("backs out one step per Esc: the grid, the shape, the tool, the card, the panel, then the pinned board's own", () => {
    const shape = run([{ type: "choose", tool: "measure-area" }, tap([LNG, LAT])]);
    const tool = run([{ type: "choose", tool: "measure-area" }]);
    const all = { grid: true, state: shape, card: true, panel: true };
    expect(escapeStep(all)).toBe("grid");
    expect(escapeStep({ ...all, grid: false })).toBe("shape");
    expect(escapeStep({ ...all, grid: false, state: tool })).toBe("tool");
    expect(escapeStep({ ...all, grid: false, state: INITIAL_TOOL_STATE })).toBe("card");
    expect(escapeStep({ grid: false, state: INITIAL_TOOL_STATE, card: false, panel: true })).toBe("panel");
    expect(escapeStep({ grid: false, state: INITIAL_TOOL_STATE, card: false, panel: false })).toBeNull();
  });

  it("pans a tapped point under the stack to 22 px above it, and only with 44 px of free map", () => {
    expect([PAN_MIN_STRIP_PX, PAN_NEAR_PX, PAN_LIFT_PX]).toEqual([44, 8, 22]);
    const stack = { left: 62, top: 120, right: 350 };
    // Under the stack: the least pan that lands it 22 px above the stack's top.
    expect(panClearOfStack({ x: 200, y: 180 }, [stack])).toBe(82);
    // Within 8 px above its top counts as under it; further up is clear.
    expect(panClearOfStack({ x: 200, y: 113 }, [stack])).toBe(15);
    expect(panClearOfStack({ x: 200, y: 111 }, [stack])).toBe(0);
    // Beside the stack, or with no stack: nothing.
    expect(panClearOfStack({ x: 40, y: 180 }, [stack])).toBe(0);
    expect(panClearOfStack({ x: 200, y: 180 }, null)).toBe(0);
    expect(panClearOfStack({ x: 200, y: 180 }, [])).toBe(0);
    // Under 44 px of free map above the stack (the 320 px box with a tall chip): no pan.
    expect(panClearOfStack({ x: 200, y: 180 }, [{ ...stack, top: 43 }])).toBe(0);
    expect(panClearOfStack({ x: 200, y: 180 }, [{ ...stack, top: 44 }])).toBe(158);
  });

  it("stops a tablet's scrolling rail at its last whole button, never into the next (MT5's check at 1024 x 600)", () => {
    // 1024 x 600 on a coarse pointer: eight 44 px buttons with 2 px gaps and a 7 px separator, from 6 px down, in 253 px.
    const tops = [6, 52, 98, 144, 190, 236, 289, 335];
    const btns = tops.map((t) => ({ top: t, bottom: t + 44 }));
    // Five fit whole (the fifth ends at 234); Drop pin (236 to 280) would show 17 px. The rail stops 6 px below the
    // fifth (240), but never past the next button's top: 236.
    expect(wholeRailHeight(btns, 253, 6)).toBe(236);
    expect(wholeRailHeight(btns, 253, 1)).toBe(235);
    // Every button fits, or none does: left as it is.
    expect(wholeRailHeight(btns, 400, 6)).toBeNull();
    expect(wholeRailHeight(btns, 40, 6)).toBeNull();
  });

  it("tests each part of the stack on its own: beside the chip and above the Tools button is free map (MT5's check)", () => {
    // 390 x 844 in full screen, in the map's pixels: the card above the chip, the Tools button beside the chip's foot.
    const tools = { left: 8, top: 600, right: 56 };
    const chip = { left: 62, top: 550, right: 366 };
    const card = { left: 62, top: 410, right: 366 };
    const parts = [tools, chip, card];
    // Beside the stack and above the Tools button: the one union box (left 8, top 410) held it; now nothing does.
    expect(panClearOfStack({ x: 30, y: 500 }, parts)).toBe(0);
    expect(panClearOfStack({ x: 30, y: 591 }, parts)).toBe(0);
    // Within 8 px of the Tools button's top, or under it: lifted 22 px above it, not above the card.
    expect(panClearOfStack({ x: 30, y: 593 }, parts)).toBe(15);
    expect(panClearOfStack({ x: 30, y: 630 }, parts)).toBe(52);
    // Under the chip: above the topmost part in its column, the card, so it is clear of both.
    expect(panClearOfStack({ x: 200, y: 600 }, parts)).toBe(212);
    // Under the card only: just above it.
    expect(panClearOfStack({ x: 200, y: 450 }, parts)).toBe(62);
    // The 44 px rule is the topmost holding part's: a card reaching the band stops the pan, a Tools button below it not.
    const tall = [tools, chip, { ...card, top: 40 }];
    expect(panClearOfStack({ x: 200, y: 600 }, tall)).toBe(0);
    expect(panClearOfStack({ x: 30, y: 630 }, tall)).toBe(52);
  });

  it("drops the mouse events a phone makes from a finger's tap on the map, and no others", () => {
    expect([GHOST_MS, GHOST_PX]).toEqual([600, 30]);
    const up = { at: 1000, x: 200, y: 300 };
    expect(isGhostOfMapTap(up, { at: 1010, x: 200, y: 300 })).toBe(true);
    expect(isGhostOfMapTap(up, { at: 1599, x: 220, y: 310 })).toBe(true);
    expect(isGhostOfMapTap(up, { at: 1600, x: 200, y: 300 })).toBe(false);
    expect(isGhostOfMapTap(up, { at: 1010, x: 240, y: 300 })).toBe(false);
    expect(isGhostOfMapTap(null, { at: 1010, x: 200, y: 300 })).toBe(false);
    expect(isGhostOfMapTap(up, { at: 990, x: 200, y: 300 })).toBe(false);
  });

  it("closes the phone's panel first, as it stands over the chip, then the shape, the tool and the card (MT5's check)", () => {
    const shape = run([{ type: "choose", tool: "measure-area" }, tap([LNG, LAT])]);
    const all = { grid: true, state: shape, card: true, panel: true, phone: true };
    expect(escapeStep(all)).toBe("grid");
    expect(escapeStep({ ...all, grid: false })).toBe("panel");
    expect(escapeStep({ ...all, grid: false, panel: false })).toBe("shape");
    // Above 600 px the order is as it was: the shape before the panel.
    expect(escapeStep({ ...all, grid: false, phone: false })).toBe("shape");
  });

  it("drops a phone's ghost mouse events only after a finger's tap on the map, never after a pan", () => {
    expect([TAP_MOVE_PX, TAP_MS]).toEqual([8, 500]);
    const down = { at: 1000, x: 200, y: 300 };
    expect(isMapTap(down, { at: 1120, x: 204, y: 303 })).toBe(true);
    expect(isMapTap(down, { at: 1500, x: 208, y: 300 })).toBe(true);
    // A pan that lifts 220 px lower (over the chip), a long press, no press on the map, or a lift before the press.
    expect(isMapTap(down, { at: 1120, x: 200, y: 520 })).toBe(false);
    expect(isMapTap(down, { at: 1501, x: 200, y: 300 })).toBe(false);
    expect(isMapTap(null, { at: 1120, x: 200, y: 300 })).toBe(false);
    expect(isMapTap(down, { at: 990, x: 200, y: 300 })).toBe(false);
  });

  it("wants the room of full screen while a drawing tool, a panel or a card shows", () => {
    expect(needsRoom({ tool: "select", panel: null, card: false })).toBe(false);
    for (const tool of TOOLS.filter((t) => t !== "select")) expect(needsRoom({ tool, panel: null, card: false }), tool).toBe(true);
    expect(needsRoom({ tool: "select", panel: "filters", card: false })).toBe(true);
    expect(needsRoom({ tool: "select", panel: null, card: true })).toBe(true);
  });

  it("gives a note pin a finger's reach and a larger dot on a coarse pointer (P3), and keeps the mouse's", () => {
    expect([notePinReach(true), notePinRadius(true)]).toEqual([30, 10]);
    expect([notePinReach(false), notePinRadius(false)]).toEqual([14, 7]);
  });

  it("moves along the map toolbar with the arrow keys: the rail's one column and the phone's grid of four", () => {
    // The phone's grid: two rows of four (Owner/Admin), in reading order.
    const grid = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: 40 + (i % 4) * 70, y: 30 + Math.floor(i / 4) * 58 }));
    expect(toolbarArrow(grid, 0, "ArrowRight")).toBe(1);
    expect(toolbarArrow(grid, 3, "ArrowRight")).toBe(4);
    expect(toolbarArrow(grid, 7, "ArrowRight")).toBe(0);
    expect(toolbarArrow(grid, 0, "ArrowLeft")).toBe(7);
    expect(toolbarArrow(grid, 1, "ArrowDown")).toBe(5);
    expect(toolbarArrow(grid, 6, "ArrowUp")).toBe(2);
    expect(toolbarArrow(grid, 6, "ArrowDown")).toBe(6);
    expect(toolbarArrow(grid, 5, "Home")).toBe(0);
    expect(toolbarArrow(grid, 2, "End")).toBe(7);
    expect(toolbarArrow(grid, 2, "Enter")).toBeNull();
    // A General contractor's five: the second row holds one cell, under the first.
    const gc = [0, 1, 2, 3, 4].map((i) => ({ x: 40 + (i % 4) * 70, y: 30 + Math.floor(i / 4) * 58 }));
    expect(toolbarArrow(gc, 2, "ArrowDown")).toBe(4);
    // The rail above 600 px: one column, so Up and Down step.
    const rail = [0, 1, 2, 3].map((i) => ({ x: 30, y: 30 + i * 48 }));
    expect(toolbarArrow(rail, 1, "ArrowDown")).toBe(2);
    expect(toolbarArrow(rail, 1, "ArrowUp")).toBe(0);
    expect(toolbarArrow(rail, 3, "ArrowDown")).toBe(3);
    expect(toolbarArrow([], 0, "ArrowDown")).toBeNull();
  });
});
