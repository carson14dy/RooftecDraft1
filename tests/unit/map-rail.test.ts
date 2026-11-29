// The map toolbar's rail (2026-11-28; docs/plan/map-toolbar-spec.md T16 to T22, C1, C2, C6, M3, M5, RO4; decisions
// 2 (a) and 6 (a)): buttons by role, the panels, the assignee filter, the options panel words, the measure readout and
// the keys.
import { afterEach, describe, expect, it } from "vitest";

import { distanceWords, type Position } from "../../app/map/geometry";
import {
  assigneeOptions,
  hasMaps,
  lassoCountWords,
  measureReadout,
  OPTION_WORDS,
  PANELS,
  panelsFor,
  railKeyEvent,
  railModel,
  ringSideLengths,
  SELECTION_NOTE,
  territoryCountWords,
  togglePanel,
  toolsFor,
  type MapRole,
} from "../../app/map/rail";
import { INITIAL_TOOL_STATE, MEASURE_CAVEAT, TOOL_WORDS, TOOLS, toolReducer, type ToolEvent, type ToolState } from "../../app/map/tools";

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
