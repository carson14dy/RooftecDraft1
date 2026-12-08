// Adapted from GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a1 (v3.10.1, 2026-11-26): bearingRows from
// packages/plugins/src/plugins/terrain-measure.ts, and forwardAzimuthDegrees, finalAzimuthDegrees, isAntipodal,
// isDegenerateSegment and compassPoint from packages/plugins/src/plugins/terrain-measure-geometry.ts (with bearingBetween
// from packages/plugins/src/plugins/route-animation-geometry.ts, which it calls). MIT License, Copyright (c) 2026
// Qiusheng Wu: see app/map/LICENSE-geolibre.md.
// Rooftec changes (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.3 G4, §7 M5): the heading part only. The
// "Terrain (3D)" readout, which sends the line's points to an outside elevation service, is left out. Positions are
// Rooftec's [lng, lat].

import type { Position } from "../geometry";

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Initial great-circle bearing from a to b, degrees clockwise from true north. */
export function forwardAzimuthDegrees(a: Position, b: Position): number {
  const lat1 = rad(a[1]);
  const lat2 = rad(b[1]);
  const dLng = rad(b[0] - a[0]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Final great-circle bearing arriving at b from a: the reversed leg, turned 180°. */
export function finalAzimuthDegrees(a: Position, b: Position): number {
  return (forwardAzimuthDegrees(b, a) + 180) % 360;
}

/** Whether two points are near enough antipodal that no bearing is defined. */
export function isAntipodal(a: Position, b: Position, toleranceDegrees = 0.01): boolean {
  if (Math.abs(a[1] + b[1]) > toleranceDegrees) return false;
  const separation = (((b[0] - a[0]) % 360) + 360) % 360;
  return Math.abs(separation - 180) <= toleranceDegrees;
}

/** Whether two points are so close that the bearing between them is noise. */
export function isDegenerateSegment(a: Position, b: Position, toleranceDegrees = 1e-9): boolean {
  if (Math.abs(a[1] - b[1]) > toleranceDegrees) return false;
  const lonGap = Math.abs(((b[0] - a[0] + 540) % 360) - 180);
  return lonGap <= toleranceDegrees;
}

const COMPASS_POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"] as const;

/** Nearest 16-point compass label for a bearing (310 gives "NW"). */
export function compassPoint(azimuthDegrees: number): string {
  const normalised = ((azimuthDegrees % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(normalised / 22.5) % 16]!;
}

/**
 * The heading rows for a measured line: the overall first-to-last bearing, and the final bearing only when it differs
 * by a degree or more (on a city-sized line it never does). Empty for fewer than two points, coincident ends or
 * antipodal ends.
 */
export function headingRows(points: readonly Position[]): Array<[string, string]> {
  if (points.length < 2) return [];
  const a = points[0]!;
  const b = points[points.length - 1]!;
  if (isDegenerateSegment(a, b) || isAntipodal(a, b)) return [];
  const show = (d: number) => `${Math.round(d) % 360}° ${compassPoint(d)}`;
  const initial = forwardAzimuthDegrees(a, b);
  const rows: Array<[string, string]> = [["Heading", show(initial)]];
  const final = finalAzimuthDegrees(a, b);
  const convergence = Math.abs(((final - initial + 540) % 360) - 180);
  if (convergence >= 1 && show(final) !== show(initial)) rows.push(["Final heading", show(final)]);
  return rows;
}
