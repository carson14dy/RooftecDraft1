import { CITY_CREDIT, MAP_LAYER_SOURCES, STORM_ATLAS_PLACEHOLDER_CREDIT } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { stormDayWords } from "../../app/components/StormPanel";
import { CREDITS } from "../../app/map/credits";
import { buildingTilesUrl, radarCells, reportFeatures } from "../../app/map/layers";
import { APPROXIMATE_PLACE, jobPinLabel, OPPORTUNITY_COLOUR, opportunityFeatures, STEP_PINS, stepBadge, stepName } from "../../app/map/layers";
import { creditLines } from "../../server/map/layers";
import { STEPS } from "../../fixtures/canvas/registry";

// MX2 (2026-11-08): the map's layer data, built in the browser from the storm and building APIs.

describe("the radar squares", () => {
  const grid = { north: 43.56, west: -96.74, rows: 2, cols: 3, di: 0.01, dj: 0.01, values: [34.4, 0, -1, -3, 12.5, 0] };
  const cells = radarCells(grid).features as Array<{ properties: { kind: string }; geometry: { coordinates: number[][][] } }>;

  it("draws estimates above zero and outside-coverage cells, and nothing for zero or no estimate computed (−1)", () => {
    expect(cells.map((c) => c.properties.kind)).toEqual(["estimate", "no_coverage", "estimate"]);
  });

  it("carries no size while the hail bins are unset: one shade, no value on the feature", () => {
    for (const c of cells) expect(Object.keys(c.properties)).toEqual(["kind"]);
  });

  it("centres each square on its cell: half a cell either side of the cell's centre", () => {
    const first = cells[0]!.geometry.coordinates[0]!;
    expect(first[0]![0]).toBeCloseTo(-96.745, 6);
    expect(first[0]![1]).toBeCloseTo(43.555, 6);
    expect(first[2]![0]).toBeCloseTo(-96.735, 6);
    expect(first[2]![1]).toBeCloseTo(43.565, 6);
  });
});

describe("the other layer data", () => {
  it("turns reports into points by kind, with no size or place on the map feature", () => {
    const f = reportFeatures([{ id: "a", kind: "hail", lat: 43.5, lon: -96.7, magnitude: 1, fScale: null, occurredAt: "2025-07-10T05:42:00Z", place: "x", preliminary: true }]);
    expect(f.features).toEqual([{ type: "Feature", properties: { id: "a", kind: "hail" }, geometry: { type: "Point", coordinates: [-96.7, 43.5] } }]);
  });

  it("asks the app's own address for building tiles, so the session goes with them", () => {
    expect(buildingTilesUrl("https://app.rooftecstudio.com")).toBe("https://app.rooftecstudio.com/api/buildings/tiles/{z}/{x}/{y}");
  });

  it("names a storm day by the day it starts", () => {
    expect(stormDayWords("2025-07-09")).toBe("Storm day Jul 9, 2025");
  });
});

// Job pins by pipeline step and storm opportunity leads (Carson, 2026-11-29, decision register part G).

describe("job pins by pipeline step", () => {
  it("take the twelve pinned steps' names and colours, word for word", () => {
    expect(Object.keys(STEP_PINS)).toEqual(STEPS.map((s: { id: string }) => s.id));
    for (const s of STEPS as Array<{ id: keyof typeof STEP_PINS; name: string; color: string }>) expect(STEP_PINS[s.id]).toEqual({ name: s.name, colour: s.color });
    expect(OPPORTUNITY_COLOUR).toBe("#2E6BFF");
    expect(Object.values(STEP_PINS).map((s) => s.colour)).not.toContain("#FF3B30");
  });

  it("badge each step with its pinned symbol, and a job in no step with the pinned no-step badge", () => {
    expect(stepBadge("quote")).toBe("rts-quote");
    expect(stepBadge("lost-dead")).toBe("rts-lost-dead");
    expect(stepBadge(null)).toBe("rts-none");
    expect(stepBadge("nope")).toBe("rts-none");
    expect(stepName(null)).toBe("Callback");
  });

  it("name a pin in the pinned pattern, and an approximate one says so", () => {
    expect(jobPinLabel({ id: "P-9001", step: "quote", address: "1 Synthetic St", approximate: false })).toBe("P-9001, Quote, 1 Synthetic St. Open its card");
    expect(jobPinLabel({ id: "P-9002", step: "paid", address: "2 Synthetic St", approximate: true })).toBe(`P-9002, Paid, 2 Synthetic St. ${APPROXIMATE_PLACE}. Open its card`);
    expect(APPROXIMATE_PLACE).toBe("Approximate place: address not found on the map");
  });
});

describe("storm opportunity features", () => {
  it("draw one point per building, naming every day it qualified on, with the building as the feature id and no address", () => {
    const fc = opportunityFeatures([
      { building: 7, at: [-96.7, 43.5], day: "2025-07-09" },
      { building: 3, at: [-96.6, 43.4], day: "2025-07-09" },
      { building: 7, at: [-96.7, 43.5], day: "2025-08-05" },
    ]);
    expect(fc.features.map((f) => f.id)).toEqual([3, 7]);
    expect(fc.features[1]!.properties).toEqual({ b: 7, days: "2025-07-09,2025-08-05", s: "S" });
    expect(fc.features[1]!.geometry).toEqual({ type: "Point", coordinates: [-96.7, 43.5] });
  });
});

// A41 T1: the layer registry's rules.
const byId = (id: string) => MAP_LAYER_SOURCES.find((s) => s.id === id)!;

describe("A41 map layer sources", () => {
  it("every source has an id once, named fields (none '*', none empty) and a credit line", () => {
    const ids = MAP_LAYER_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of MAP_LAYER_SOURCES) {
      expect(s.fields.length, s.id).toBeGreaterThan(0);
      for (const f of s.fields) {
        expect(f.trim(), s.id).not.toBe("");
        expect(f, s.id).not.toContain("*");
      }
      expect(s.credit.trim(), s.id).not.toBe("");
    }
  });

  it("no layer carries an owner, mailing or contractor field", () => {
    for (const s of MAP_LAYER_SOURCES) for (const f of s.fields) expect(f, s.id).not.toMatch(/owner|own_|mailing|contractor/i);
  });

  it("the Storm Atlas placeholder is 'not imported' and every other source is live", () => {
    expect(byId("storm-atlas").status).toBe("not imported");
    expect(byId("storm-atlas").credit).toBe(STORM_ATLAS_PLACEHOLDER_CREDIT);
    expect(MAP_LAYER_SOURCES.filter((s) => s.status === "live").length).toBe(MAP_LAYER_SOURCES.length - 1);
    expect(creditLines().some((l) => l.id === "storm-atlas")).toBe(false);
  });

  it("credit lines equal the map's own lines word for word where they overlap", () => {
    const pairs: Array<[string, string]> = [["basemap", "street"], ["aerial", "aerial"], ["buildings", "buildings"], ["storm-reports", "reports"], ["storm-radar", "radar"]];
    for (const [id, source] of pairs) expect(byId(id).credit, id).toBe(CREDITS.find((c) => c.source === source)!.draft);
    expect(byId("city-permits").credit).toBe(CITY_CREDIT);
    expect(byId("city-parcels").credit).toBe(CITY_CREDIT);
  });
});
