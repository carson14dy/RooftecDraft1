/**
 * Map toolbar geometry (MT0, 2026-11-25): pure functions for the tool rail's measure, lasso, territory and route
 * tools. No I/O, no MapLibre, no DOM: positions in, numbers and shapes out, so each is tested on its own.
 *
 * Positions are [lng, lat] in degrees (WGS 84), as GeoJSON and MapLibre use them. Distances and areas are on a sphere
 * of the WGS 84 mean radius: at Sioux Falls' scale (a few kilometres) that is within about half a percent of the
 * ellipsoid, far finer than a map tap. A map measurement is a rough, internal estimate (docs/plan/map-toolbar.md §4):
 * it is never a roof measurement, never has a pitch, and never reaches a customer document (R8, invariant 3).
 */

export type Position = [number, number];

/** WGS 84 mean radius, metres. */
export const EARTH_RADIUS_M = 6_371_008.8;
export const FEET_PER_METRE = 3.280839895;
export const SQ_FEET_PER_SQ_METRE = FEET_PER_METRE * FEET_PER_METRE;
const FEET_PER_MILE = 5280;
const SQ_FEET_PER_ACRE = 43_560;

const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance between two positions, metres (haversine). */
export function distanceM(a: Position, b: Position): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The length of a path through the positions in order, metres. */
export function pathLengthM(path: readonly Position[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceM(path[i - 1]!, path[i]!);
  return total;
}

/** A ring with its closing position dropped, if it repeats the first. */
function openRing(ring: readonly Position[]): Position[] {
  const r = [...ring];
  if (r.length > 1 && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1]) r.pop();
  return r;
}

/**
 * The area inside a ring, square metres, on the sphere (the spherical-excess method of Chamberlain and Duquette,
 * "Some Algorithms for Polygons on a Sphere", JPL 2007). Either winding; fewer than three positions is zero area.
 */
export function ringAreaM2(ring: readonly Position[]): number {
  const r = openRing(ring);
  const n = r.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const lower = r[i]!;
    const middle = r[(i + 1) % n]!;
    const upper = r[(i + 2) % n]!;
    sum += (rad(upper[0]) - rad(lower[0])) * Math.sin(rad(middle[1]));
  }
  return Math.abs((sum * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/** Whether a position is inside a ring (ray casting on the plate carrée; fine at city scale). Edges count as outside. */
export function pointInRing(p: Position, ring: readonly Position[]): boolean {
  const r = openRing(ring);
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!;
    const [xj, yj] = r[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The positions that fall inside a ring, kept in their order. */
export function pointsInRing<T extends { position: Position }>(items: readonly T[], ring: readonly Position[]): T[] {
  const r = openRing(ring);
  if (r.length < 3) return [];
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of r) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  return items.filter(({ position: [x, y] }) => x >= west && x <= east && y >= south && y <= north && pointInRing([x, y], r));
}

/** Whether two segments cross (touching at a shared end does not count). */
function segmentsCross(a: Position, b: Position, c: Position, d: Position): boolean {
  const orient = (p: Position, q: Position, s: Position) => Math.sign((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
}

/**
 * Whether a drawn ring crosses itself. PostGIS refuses an invalid territory (st_isvalid, migration 024), so the
 * drawing tool checks first and says so instead of sending a shape the database will turn away.
 */
export function ringCrossesItself(ring: readonly Position[]): boolean {
  const r = openRing(ring);
  const n = r.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = r[i]!;
    const b = r[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // the closing edge shares the first position
      if (segmentsCross(a, b, r[j]!, r[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** Local east/north metres from an origin (equirectangular): for simplification only, where small errors are harmless. */
function toLocal(p: Position, origin: Position): [number, number] {
  return [rad(p[0] - origin[0]) * Math.cos(rad(origin[1])) * EARTH_RADIUS_M, rad(p[1] - origin[1]) * EARTH_RADIUS_M];
}

/**
 * A freehand line or lasso thinned to the positions that matter (Douglas–Peucker), within a tolerance in metres. A
 * finger drag gives hundreds of positions; a territory needs tens. The first and last positions always stay.
 */
export function simplify(path: readonly Position[], toleranceM: number): Position[] {
  if (path.length <= 2) return [...path];
  const origin = path[0]!;
  const local = path.map((p) => toLocal(p, origin));
  const keep = new Uint8Array(path.length);
  keep[0] = 1;
  keep[path.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, path.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const [ax, ay] = local[first]!;
    const [bx, by] = local[last]!;
    const len = Math.hypot(bx - ax, by - ay);
    let worst = -1;
    let worstD = 0;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = local[i]!;
      const d = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst > 0 && worstD > toleranceM) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return path.filter((_, i) => keep[i]);
}

/**
 * A visiting order for a door-knock list: nearest neighbour from the start, then 2-opt until no swap shortens the
 * walk. Straight-line distances, in the browser, with no routing service (no paid routing, MX4). It returns indexes
 * into `stops`; the start, if given, is where the walk begins and is not itself a stop. Good enough for a street's
 * worth of doors (tens to a few hundred stops); not an optimal tour, and the screen never calls it one.
 */
export function walkOrder(stops: readonly Position[], start?: Position): number[] {
  const n = stops.length;
  if (n === 0) return [];
  const left = new Set(stops.map((_, i) => i));
  const order: number[] = [];
  let here: Position = start ?? stops[0]!;
  if (!start) {
    order.push(0);
    left.delete(0);
  }
  while (left.size) {
    let best = -1;
    let bestD = Infinity;
    for (const i of left) {
      const d = distanceM(here, stops[i]!);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    order.push(best);
    left.delete(best);
    here = stops[best]!;
  }
  // 2-opt over the open path (the start, if any, stays fixed ahead of it). Bounded passes keep a long list responsive.
  const at = (k: number): Position => (k < 0 ? start! : stops[order[k]!]!);
  const from = start ? -1 : 0;
  for (let pass = 0, improved = true; improved && pass < 50; pass++) {
    improved = false;
    for (let i = from + 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = distanceM(at(i - 1), at(i)) + (j + 1 < n ? distanceM(at(j), at(j + 1)) : 0);
        const after = distanceM(at(i - 1), at(j)) + (j + 1 < n ? distanceM(at(i), at(j + 1)) : 0);
        if (after < before - 1e-6) {
          order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return order;
}

/** A distance in a contractor's words: feet under a tenth of a mile, then miles to two places. */
export function distanceWords(metres: number): string {
  const ft = metres * FEET_PER_METRE;
  if (ft < FEET_PER_MILE / 10) return `${Math.round(ft).toLocaleString("en-US")} ft`;
  return `${(ft / FEET_PER_MILE).toFixed(2)} mi`;
}

/**
 * An area in a contractor's words: square feet, then acres from a quarter acre. Never "squares": a flat area on the
 * map is not a roof area, which needs a pitch the map cannot give (plan §5).
 */
export function areaWords(squareMetres: number): string {
  const sqft = squareMetres * SQ_FEET_PER_SQ_METRE;
  if (sqft < SQ_FEET_PER_ACRE / 4) return `${Math.round(sqft).toLocaleString("en-US")} sq ft`;
  return `${(sqft / SQ_FEET_PER_ACRE).toFixed(2)} acres`;
}
