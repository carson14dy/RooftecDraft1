import { describe, expect, it } from "vitest";

import type { Position } from "../../app/map/geometry";
import { drawingFeatures, INITIAL_TOOL_STATE, LASSO_TAP_HINT, lassoInput, MEASURE_CAVEAT, measureReading, TAP_HINTS, toolHint, TOOLS, TOOL_WORDS, toolReducer, type ToolEvent, type ToolState } from "../../app/map/tools";

// MT0 (2026-11-25): the tool rail's state. One tool at a time; Esc backs out one step; measurements carry their caveat.

const run = (events: ToolEvent[], from: ToolState = INITIAL_TOOL_STATE) => events.reduce(toolReducer, from);
const P = (x: number, y: number): Position => [-96.73 + x * 0.001, 43.545 + y * 0.001];

describe("choosing tools", () => {
  it("starts on Select, where taps go to the map's own dots and pins", () => {
    expect(INITIAL_TOOL_STATE.tool).toBe("select");
    expect(run([{ type: "tap", at: P(0, 0) }]).points).toEqual([]);
  });

  it("names every tool with a hint", () => {
    for (const t of TOOLS) expect(TOOL_WORDS[t].label.length).toBeGreaterThan(0);
  });

  it("drops a half-drawn shape when another tool is chosen", () => {
    const s = run([{ type: "choose", tool: "measure-area" }, { type: "tap", at: P(0, 0) }, { type: "choose", tool: "lasso" }]);
    expect(s).toMatchObject({ tool: "lasso", points: [] });
  });

  it("goes back to Select when the active tool is chosen again", () => {
    expect(run([{ type: "choose", tool: "pin" }, { type: "choose", tool: "pin" }]).tool).toBe("select");
  });
});

describe("Esc backs out one step", () => {
  it("drops the shape first, then the tool", () => {
    const drawing = run([{ type: "choose", tool: "territory" }, { type: "tap", at: P(0, 0) }]);
    const once = toolReducer(drawing, { type: "escape" });
    expect(once).toMatchObject({ tool: "territory", points: [] });
    expect(toolReducer(once, { type: "escape" }).tool).toBe("select");
  });
});

describe("drawing", () => {
  const square: ToolEvent[] = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)].map((at) => ({ type: "tap", at }));

  it("closes a ring on finish, with no problem", () => {
    const s = run([{ type: "choose", tool: "territory" }, ...square, { type: "finish" }]);
    expect(s).toMatchObject({ done: true, problem: null });
    expect(s.points).toHaveLength(4);
  });

  it("refuses a ring that crosses itself, in words, before it reaches the database", () => {
    const bow: ToolEvent[] = [P(0, 0), P(1, 1), P(1, 0), P(0, 1)].map((at) => ({ type: "tap", at }));
    const s = run([{ type: "choose", tool: "territory" }, ...bow, { type: "finish" }]);
    expect(s.problem).toMatch(/crosses itself/);
  });

  it("refuses a ring with fewer than three corners, and a line with fewer than two points", () => {
    expect(run([{ type: "choose", tool: "measure-area" }, { type: "tap", at: P(0, 0) }, { type: "finish" }]).problem).toMatch(/three corners/);
    expect(run([{ type: "choose", tool: "measure-distance" }, { type: "tap", at: P(0, 0) }, { type: "finish" }]).problem).toMatch(/two points/);
  });

  it("undoes the last corner and reopens a finished shape", () => {
    const s = run([{ type: "choose", tool: "measure-area" }, ...square, { type: "finish" }, { type: "undo" }]);
    expect(s).toMatchObject({ done: false });
    expect(s.points).toHaveLength(3);
  });

  it("starts a new shape on the next tap after a finished one", () => {
    const s = run([{ type: "choose", tool: "measure-distance" }, { type: "tap", at: P(0, 0) }, { type: "tap", at: P(1, 0) }, { type: "finish" }, { type: "tap", at: P(5, 5) }]);
    expect(s.points).toEqual([P(5, 5)]);
    expect(s.done).toBe(false);
  });

  it("drops one pin per tap, finished at once", () => {
    const s = run([{ type: "choose", tool: "pin" }, { type: "tap", at: P(2, 2) }]);
    expect(s).toMatchObject({ done: true, points: [P(2, 2)] });
  });

  it("takes a freehand lasso as one drag, thinned, and only on the lasso", () => {
    const path: Position[] = Array.from({ length: 200 }, (_, i) => {
      const a = (i / 200) * 2 * Math.PI;
      return [-96.73 + 0.001 * Math.cos(a), 43.545 + 0.001 * Math.sin(a)];
    });
    const s = run([{ type: "choose", tool: "lasso" }, { type: "drag", path }]);
    expect(s.done).toBe(true);
    expect(s.points.length).toBeLessThan(path.length);
    expect(s.points.length).toBeGreaterThanOrEqual(3);
    expect(run([{ type: "choose", tool: "territory" }, { type: "drag", path }]).points).toEqual([]);
  });

  it("starts the same tool afresh once the screen has acted on the shape", () => {
    const s = run([{ type: "choose", tool: "territory" }, ...square, { type: "finish" }, { type: "consumed" }]);
    expect(s).toMatchObject({ tool: "territory", points: [], done: false });
  });
});

describe("measure readings", () => {
  it("reads a distance in feet with the caveat, and nothing before a second point", () => {
    const one = run([{ type: "choose", tool: "measure-distance" }, { type: "tap", at: P(0, 0) }]);
    expect(measureReading(one)).toBeNull();
    const two = toolReducer(one, { type: "tap", at: P(0, 0.1) });
    expect(measureReading(two)).toEqual({ value: "36 ft", caveat: MEASURE_CAVEAT });
  });

  it("reads an area in square feet, never squares, and says it is not a roof measurement", () => {
    const s = run([{ type: "choose", tool: "measure-area" }, ...[P(0, 0), P(0.1, 0), P(0.1, 0.1)].map((at) => ({ type: "tap" as const, at }))]);
    const r = measureReading(s)!;
    expect(r.value).toMatch(/sq ft$/);
    expect(r.caveat).toMatch(/not a roof measurement/);
    expect(r.caveat).toMatch(/never on a customer document/);
  });

  it("gives no reading for the tools that do not measure", () => {
    expect(measureReading(run([{ type: "choose", tool: "lasso" }, { type: "tap", at: P(0, 0) }]))).toBeNull();
  });
});

describe("the drawing layer", () => {
  it("draws corners, then the open line, then the closed ring", () => {
    const roles = (s: ToolState) => (drawingFeatures(s).features as Array<{ properties: { role: string } }>).map((f) => f.properties.role);
    const one = run([{ type: "choose", tool: "territory" }, { type: "tap", at: P(0, 0) }]);
    expect(roles(one)).toEqual(["corner"]);
    const two = toolReducer(one, { type: "tap", at: P(1, 0) });
    expect(roles(two)).toEqual(["corner", "corner", "line"]);
    const three = toolReducer(two, { type: "tap", at: P(1, 1) });
    expect(roles(three)).toEqual(["corner", "corner", "corner", "ring"]);
  });
});

describe("the lasso on a finger (MT5, P10)", () => {
  it("takes tapped corners only on a coarse pointer, and a drag or taps with a mouse", () => {
    expect(lassoInput(true)).toBe("taps");
    expect(lassoInput(false)).toBe("drag-or-taps");
  });

  it("says so in the lasso's hint on a coarse pointer (Proposed words), and leaves every hint as it is with a mouse", () => {
    expect(LASSO_TAP_HINT).toBe("Tap each corner around the buildings, then tap Finish.");
    expect(toolHint("lasso", { coarse: true })).toBe(LASSO_TAP_HINT);
    expect(toolHint("lasso", { coarse: false })).toBe("Drag around the buildings to select them, or tap corners and double-tap.");
    expect(toolHint("lasso")).toBe(TOOL_WORDS.lasso.hint);
    for (const t of TOOLS) {
      expect(toolHint(t, { coarse: false })).toBe(TOOL_WORDS[t].hint);
      expect(toolHint(t)).toBe(TOOL_WORDS[t].hint);
    }
  });

  it("names no key in a finger's hints (MT5's check; Proposed words): a phone has no Enter to press", () => {
    expect(TAP_HINTS).toEqual({
      "measure-distance": "Tap points along the line. Double-tap to finish.",
      "measure-area": "Tap the corners. Double-tap to close the shape.",
      lasso: LASSO_TAP_HINT,
      territory: "Tap the territory's corners. Double-tap to close it.",
    });
    for (const t of TOOLS) {
      const hint = toolHint(t, { coarse: true });
      expect(hint, t).not.toMatch(/Enter|press|Drag/);
      expect(hint, t).toBe(TAP_HINTS[t] ?? TOOL_WORDS[t].hint);
    }
    // Select's and Drop pin's own hints name no key, so a finger reads them as they are.
    expect(toolHint("select", { coarse: true })).toBe(TOOL_WORDS.select.hint);
    expect(toolHint("pin", { coarse: true })).toBe(TOOL_WORDS.pin.hint);
  });
});
