// The GeoLibre parts copied for the map toolbar (2026-11-28; docs/plan/map-toolbar-spec.md §11.3): side lengths,
// lasso selection modes, the heading of a measured line, the key guard and the paint recipes.
import { describe, expect, it } from "vitest";

import { edgeLengthLines, edgeLengthLayer, ringSides, MAX_EDGE_LABELS } from "../../app/map/geolibre/edge-lengths";
import { compassPoint, forwardAzimuthDegrees, headingRows } from "../../app/map/geolibre/heading";
import { isEditableTarget } from "../../app/map/geolibre/keys";
import { clusterCirclePaint, heatmapColorRampExpression, heatmapPaint } from "../../app/map/geolibre/paint";
import { applySelection, selectionModeFromModifiers, suspendedCameraHandlers, CAMERA_HANDLERS } from "../../app/map/geolibre/selection";
import { distanceM, type Position } from "../../app/map/geometry";

// A block near the office: about 100 m on each side.
const LNG = -96.73;
const LAT = 43.55;
const dLat = 100 / 111_195;
const dLng = dLat / Math.cos((LAT * Math.PI) / 180);
const square: Position[] = [[LNG, LAT], [LNG + dLng, LAT], [LNG + dLng, LAT + dLat], [LNG, LAT + dLat], [LNG, LAT]];

const poly = (ring: Position[]) => ({ type: "Feature" as const, properties: {}, geometry: { type: "Polygon" as const, coordinates: [ring] } });

describe("side lengths (GeoLibre edge-lengths)", () => {
  it("labels each side of a square in feet", () => {
    const fc = edgeLengthLines([poly(square)]);
    expect(fc.features).toHaveLength(4);
    for (const f of fc.features) {
      expect(f.properties.meters).toBeGreaterThan(99);
      expect(f.properties.meters).toBeLessThan(101);
      expect(f.properties.label).toMatch(/^3\d\d ft$/);
    }
  });

  it("treats the extra corners of a straight side as one side", () => {
    const densified: Position[] = [square[0]!, [LNG + dLng / 2, LAT], ...square.slice(1)];
    expect(ringSides(densified)).toHaveLength(4);
  });

  it("measures a side as Rooftec's distance does", () => {
    const fc = edgeLengthLines([poly(square)]);
    const first = fc.features[0]!;
    const c = first.geometry.coordinates as Position[];
    expect(first.properties.meters).toBeCloseTo(distanceM(c[0]!, c[c.length - 1]!), 6);
  });

  it("skips points and lines, and gives nothing past the label cap", () => {
    expect(edgeLengthLines([{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [LNG, LAT] } }]).features).toHaveLength(0);
    const many = Array.from({ length: MAX_EDGE_LABELS / 4 + 1 }, () => poly(square));
    expect(edgeLengthLines(many).features).toHaveLength(0);
  });

  it("labels a long side in feet, never in miles (spec M5)", () => {
    const big: Position[] = square.map(([x, y]) => [LNG + (x - LNG) * 20, LAT + (y - LAT) * 20]);
    const fc = edgeLengthLines([poly(big)]);
    expect(fc.features.every((f) => /^[\d,]+ ft$/.test(f.properties.label))).toBe(true);
    expect(fc.features[0]!.properties.label).toMatch(/^6,5\d\d ft$/);
  });

  it("draws the labels in the street style's font, never in miles for a short side", () => {
    expect(edgeLengthLayer().layout["text-font"]).toEqual(["Noto Sans Bold"]);
    const fc = edgeLengthLines([poly(square)]);
    expect(fc.features.every((f) => !/mi|km|m$/.test(f.properties.label))).toBe(true);
  });
});

describe("lasso selection (GeoLibre feature-selection)", () => {
  const items = [
    { id: "a", position: [LNG + dLng / 2, LAT + dLat / 2] as Position },
    { id: "b", position: [LNG + dLng * 2, LAT + dLat / 2] as Position },
    { id: "c", position: [LNG + dLng / 4, LAT + dLat / 4] as Position },
  ];

  it("maps Shift to add, Alt to remove, both to the overlap", () => {
    expect(selectionModeFromModifiers(false, false)).toBe("new");
    expect(selectionModeFromModifiers(true, false)).toBe("add");
    expect(selectionModeFromModifiers(false, true)).toBe("remove");
    expect(selectionModeFromModifiers(true, true)).toBe("intersect");
  });

  it("combines a ring with the current selection by mode", () => {
    expect(applySelection(items, square, "new", new Set(["b"])).ids).toEqual(["a", "c"]);
    expect(applySelection(items, square, "add", new Set(["b"])).ids).toEqual(["a", "b", "c"]);
    expect(applySelection(items, square, "remove", new Set(["a", "b"])).ids).toEqual(["b"]);
    expect(applySelection(items, square, "intersect", new Set(["a", "b"])).ids).toEqual(["a"]);
    expect(applySelection(items, square, "new", new Set()).partial).toBe(false);
  });

  it("freezes the camera while a shape is drawn and keeps it live for Select", () => {
    expect(suspendedCameraHandlers(true)).toEqual(CAMERA_HANDLERS);
    expect(suspendedCameraHandlers(false)).toEqual(["boxZoom"]);
  });
});

describe("heading (GeoLibre terrain-measure, heading part)", () => {
  it("gives the bearing and compass point of a line", () => {
    expect(headingRows([[LNG, LAT], [LNG + 0.01, LAT]])).toEqual([["Heading", "90° E"]]);
    expect(headingRows([[LNG, LAT], [LNG, LAT + 0.01]])).toEqual([["Heading", "0° N"]]);
    expect(Math.round(forwardAzimuthDegrees([LNG, LAT], [LNG - 0.01, LAT - 0.01]))).toBeGreaterThan(180);
    expect(compassPoint(310)).toBe("NW");
    expect(compassPoint(359.9)).toBe("N");
  });

  it("gives no heading for one point or coincident ends", () => {
    expect(headingRows([[LNG, LAT]])).toEqual([]);
    expect(headingRows([[LNG, LAT], [LNG, LAT]])).toEqual([]);
  });
});

describe("the key guard and the paint recipes", () => {
  it("ignores anything that is not an element", () => {
    expect(isEditableTarget(null)).toBe(false);
  });

  it("builds a heatmap ramp from transparent to the last colour", () => {
    const e = heatmapColorRampExpression(["#111", "#222"]);
    expect(e).toEqual(["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)", 0.5, "#111", 1, "#222"]);
    expect(heatmapPaint({ weightProperty: "n", weightMax: 4 })["heatmap-weight"]).toEqual(["/", ["max", 0, ["to-number", ["get", "n"], 0]], 4]);
    expect(heatmapPaint()["heatmap-weight"]).toBe(1);
  });

  it("steps the count bubbles by count", () => {
    expect(clusterCirclePaint("#7C8794")["circle-radius"]).toEqual(["step", ["get", "point_count"], 16, 50, 22, 200, 30]);
  });
});
