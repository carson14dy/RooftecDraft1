import { describe, expect, it } from "vitest";

import {
  areaWords,
  distanceM,
  distanceWords,
  EARTH_RADIUS_M,
  pathLengthM,
  pointInRing,
  pointsInRing,
  ringAreaM2,
  ringCrossesItself,
  simplify,
  walkOrder,
  type Position,
} from "../../app/map/geometry";

// MT0 (2026-11-25): the map toolbar's geometry. Expected values are worked by hand on the sphere, not read back
// from the code: one degree of latitude is R·π/180 metres.

const DEG_M = (EARTH_RADIUS_M * Math.PI) / 180; // 111,194.9 m
const SF: Position = [-96.73, 43.545];

describe("distances", () => {
  it("measures a degree of latitude as R·π/180", () => {
    expect(distanceM([SF[0], 43], [SF[0], 44])).toBeCloseTo(DEG_M, 3);
  });

  it("shrinks a degree of longitude by the cosine of the latitude", () => {
    const along = distanceM([-97, 43.545], [-96, 43.545]);
    expect(along / (DEG_M * Math.cos((43.545 * Math.PI) / 180))).toBeCloseTo(1, 4);
  });

  it("is zero between a position and itself, and the same either way", () => {
    expect(distanceM(SF, SF)).toBe(0);
    const a: Position = [-96.75, 43.55];
    expect(distanceM(SF, a)).toBeCloseTo(distanceM(a, SF), 9);
  });

  it("adds a path's legs in order", () => {
    const p: Position[] = [SF, [SF[0], SF[1] + 0.001], [SF[0], SF[1] + 0.003]];
    expect(pathLengthM(p)).toBeCloseTo(0.003 * DEG_M, 3);
    expect(pathLengthM([SF])).toBe(0);
  });
});

describe("areas", () => {
  // A 0.001° square at 43.545° N: (0.001·DEG_M)² · cos(lat), within the small-square approximation's error.
  const d = 0.001;
  const square: Position[] = [SF, [SF[0] + d, SF[1]], [SF[0] + d, SF[1] + d], [SF[0], SF[1] + d]];
  const flat = (d * DEG_M) ** 2 * Math.cos(((SF[1] + d / 2) * Math.PI) / 180);

  it("matches a small square's flat area within a tenth of a percent", () => {
    expect(Math.abs(ringAreaM2(square) / flat - 1)).toBeLessThan(0.001);
  });

  it("gives the same area for either winding, with or without the closing position", () => {
    const a = ringAreaM2(square);
    expect(ringAreaM2([...square].reverse())).toBeCloseTo(a, 6);
    expect(ringAreaM2([...square, square[0]!])).toBeCloseTo(a, 6);
  });

  it("is zero for fewer than three corners", () => {
    expect(ringAreaM2([SF, [SF[0] + d, SF[1]]])).toBe(0);
  });
});

describe("inside a drawn shape", () => {
  const ring: Position[] = [[-96.74, 43.54], [-96.72, 43.54], [-96.72, 43.55], [-96.74, 43.55]];

  it("finds a point inside and one outside", () => {
    expect(pointInRing([-96.73, 43.545], ring)).toBe(true);
    expect(pointInRing([-96.71, 43.545], ring)).toBe(false);
  });

  it("handles a concave shape: the notch of an L is outside", () => {
    const l: Position[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
    expect(pointInRing([0.5, 1.5], l)).toBe(true);
    expect(pointInRing([1.5, 1.5], l)).toBe(false);
  });

  it("keeps the items inside, in their order", () => {
    const items = [
      { id: "a", position: [-96.73, 43.545] as Position },
      { id: "b", position: [-96.8, 43.545] as Position },
      { id: "c", position: [-96.725, 43.548] as Position },
    ];
    expect(pointsInRing(items, ring).map((x) => x.id)).toEqual(["a", "c"]);
    expect(pointsInRing(items, ring.slice(0, 2))).toEqual([]);
  });
});

describe("a shape that crosses itself", () => {
  it("finds a bow tie and passes a plain square", () => {
    expect(ringCrossesItself([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(true);
    expect(ringCrossesItself([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(false);
    expect(ringCrossesItself([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]])).toBe(false);
  });

  it("never calls a triangle crossed", () => {
    expect(ringCrossesItself([[0, 0], [1, 0], [0, 1]])).toBe(false);
  });
});

describe("thinning a freehand line", () => {
  it("drops points within the tolerance and keeps the ends and the corner", () => {
    // East 100 m with half-metre wobble, then north 100 m: the corner stays, the wobble goes.
    const m = 1 / DEG_M;
    const cosLat = Math.cos((SF[1] * Math.PI) / 180);
    const path: Position[] = [];
    for (let i = 0; i <= 100; i += 5) path.push([SF[0] + (i * m) / cosLat, SF[1] + (i % 10 ? 0.5 : 0) * m]);
    for (let i = 5; i <= 100; i += 5) path.push([SF[0] + (100 * m) / cosLat, SF[1] + i * m]);
    const out = simplify(path, 2);
    expect(out.length).toBe(3);
    expect(out[0]).toEqual(path[0]);
    expect(out[2]).toEqual(path[path.length - 1]);
  });

  it("leaves a two-point line as it is", () => {
    expect(simplify([SF, [SF[0] + 0.01, SF[1]]], 2)).toHaveLength(2);
  });
});

describe("a walking order for a door-knock list", () => {
  const along = (k: number): Position => [SF[0] + k * 0.0005, SF[1]];

  it("walks a street in order from its first door", () => {
    const stops = [along(0), along(3), along(1), along(4), along(2)];
    expect(walkOrder(stops)).toEqual([0, 2, 4, 1, 3]);
  });

  it("starts from a given place that is not itself a stop", () => {
    const stops = [along(1), along(3), along(2)];
    expect(walkOrder(stops, along(4))).toEqual([1, 2, 0]);
  });

  it("visits every stop exactly once", () => {
    const stops: Position[] = Array.from({ length: 60 }, (_, i) => [SF[0] + ((i * 37) % 13) * 0.0004, SF[1] + ((i * 17) % 11) * 0.0003]);
    const order = walkOrder(stops);
    expect([...order].sort((a, b) => a - b)).toEqual(stops.map((_, i) => i));
  });

  it("is never longer than nearest-neighbour alone (2-opt only shortens)", () => {
    // Two rows of houses: nearest-neighbour alone zig-zags back; 2-opt untangles it.
    const stops: Position[] = [along(0), along(1), along(2), along(3), [SF[0] + 0.0015, SF[1] + 0.0004], [SF[0], SF[1] + 0.0004]];
    const order = walkOrder(stops);
    const len = (o: number[]) => pathLengthM(o.map((i) => stops[i]!));
    expect(len(order)).toBeLessThanOrEqual(len([0, 1, 2, 3, 4, 5]) + 1e-6);
  });

  it("returns nothing for no stops", () => {
    expect(walkOrder([])).toEqual([]);
  });
});

describe("in a contractor's words", () => {
  it("gives feet under a tenth of a mile, then miles", () => {
    expect(distanceWords(30.48)).toBe("100 ft");
    expect(distanceWords(1609.344)).toBe("1.00 mi");
  });

  it("gives square feet under a quarter acre, then acres, and never squares", () => {
    expect(areaWords(92.903)).toBe("1,000 sq ft");
    expect(areaWords(4046.856)).toBe("1.00 acres");
    expect(areaWords(500)).not.toMatch(/square(s)?\b|sq\.? ?$/i);
  });
});
